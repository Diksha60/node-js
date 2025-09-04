import { Inject, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  SocketEvents,
  SocketPayloads,
} from 'src/common/constants/socket-events';
import { SocketService } from 'src/common/socket/socket.service';
import { SocketStore } from 'src/common/socket/socket.store';
import {
  ConversationParticipantService,
  ConversationParticipantWithUser,
} from 'src/conversation-participant/conversation-participant.service';
import {
  ConversationsService,
  ConversationWithCreatedBy,
} from 'src/conversations/conversations.service';
import {
  MessageDocument,
  MessageStatus,
  MessageTypes,
} from 'src/messages/entities/message.entity';
import { MessageService } from 'src/messages/messages.service';
import { UsersService } from 'src/users/users.service';
import {
  CreateConversationDto,
  InitializeChatDto,
  seenMessageDto,
  SendMessageDto,
  tickNoteDto,
} from './chat.validator';
import { ConversationType } from 'src/conversations/entities/conversation.entity';
import { UserDocument } from 'src/users/entities/user.entity';
import { Socket } from 'socket.io';
import { MinioService } from 'src/minio/minio.service';

type NonLogMessageDocument = Omit<MessageDocument, 'messageType'> & {
  messageType: Exclude<MessageTypes, MessageTypes.LOG>;
  sender: UserDocument;
};

@Injectable()
export class ChatService {
  constructor(
    @Inject() private readonly MessageService: MessageService,
    @Inject() private readonly SocketService: SocketService,
    @Inject() private readonly SocketStore: SocketStore,
    @Inject() private readonly ConversationsService: ConversationsService,
    @Inject()
    private readonly ConversationParticipantService: ConversationParticipantService,
    @Inject() private readonly UsersService: UsersService,
    @Inject() private readonly MinioService: MinioService,
  ) {}

  addToStore(clientId, userId) {
    this.SocketStore.addTemp(userId, clientId);
    console.log(this.SocketStore.getTemp());
  }

  validateCreateConversation(clientId: string, data: CreateConversationDto) {
    const { participants } = data;
    const userId = this.SocketStore.getUserFromSocket(clientId);
    if (!userId) throw new Error('Initiate socket connection');

    const allParticipants = [
      ...participants.map((parti) => parti.toString()),
      ...(participants.includes(userId) ? [] : [userId]),
    ];
    if (allParticipants.length < 2) throw new Error('Invalid participants');
    return { allParticipants, userId };
  }

  async createUsersIfNotExists(allParticipants: string[]) {
    const usersInfo = await this.UsersService.findWhere({
      userId: { $in: allParticipants },
    });

    const allUserInfo = [...usersInfo];
    if (allParticipants.length !== usersInfo.length) {
      const addNewUsers = await this.UsersService.addNewUsers(
        allParticipants,
        usersInfo,
      );
      allUserInfo.push(...addNewUsers);
    }
    return { allUserInfo };
  }

  async createConversationIfNotExists(
    userId: string,
    allParticipants: string[],
  ): Promise<Types.ObjectId> {
    const conversationParticipants =
      await this.ConversationParticipantService.getPastConversation(
        allParticipants,
      );
    if (conversationParticipants.length > 0)
      return conversationParticipants[0].conversation;
    const newConversation = await this.createNewConversation(
      userId,
      allParticipants,
    );
    return newConversation;
  }

  async createNewConversation(
    userId: string,
    allParticipants: string[],
  ): Promise<Types.ObjectId> {
    const userInfo = await this.UsersService.findWhere({ userId });
    const conversation = await this.ConversationsService.save({
      createdBy: userInfo[0]._id,
      conversationType:
        allParticipants.length > 2
          ? ConversationType.GROUP
          : allParticipants.length <= 1
            ? ConversationType.NOTE
            : ConversationType.PRIVATE,
    });

    return conversation._id;
  }

  async addParticipantsIfNotExists(
    conversationId: Types.ObjectId,
    allUserInfo: UserDocument[],
  ) {
    const participantsInfo =
      await this.ConversationParticipantService.findWhere({
        conversation: conversationId,
      });
    const newParticipantsUserInfo = allUserInfo.filter((userInfo) =>
      participantsInfo.every(
        (participantInfo) =>
          participantInfo.user.toString() !== userInfo._id.toString(),
      ),
    );
    const conversationParticipant =
      await this.ConversationParticipantService.saveMany(
        newParticipantsUserInfo.map((participant) => ({
          conversation: conversationId,
          user: participant._id,
        })),
      );

    // Update in conversation with participants
    await this.ConversationsService.update(conversationId, {
      $addToSet: {
        participants: conversationParticipant,
      },
    });
  }

  async createConversation(clientId: string, data: CreateConversationDto) {
    const { userId, allParticipants } = this.validateCreateConversation(
      clientId,
      data,
    );
    const { allUserInfo } = await this.createUsersIfNotExists(allParticipants);
    const conversation = await this.createConversationIfNotExists(
      userId,
      allParticipants,
    );

    await this.addParticipantsIfNotExists(conversation, allUserInfo);
    return {
      event: SocketEvents.CONVERSATION_INFO,
      data: { conversationId: conversation },
    };
  }

  async sendMessage(clientId: string, data: SendMessageDto) {
    const userId = this.SocketStore.getUserFromSocket(clientId);
    if (!userId) throw new Error('Initiate socket connection');

    const { conversationId, message, replyMessageId, media } = data;

    const mediaUrls = await Promise.all(
      media?.map((x) => this.MinioService.getPresignedUrl(x)) ?? [],
    );

    const { conversation, participants } =
      await this.validateUserPartOfConversation(userId, conversationId);

    let replyMessage: NonLogMessageDocument | undefined;
    if (replyMessageId)
      replyMessage = await this.validateMessagePartOfConversation(
        replyMessageId,
        conversationId,
      );

    const messageInfo = await this.createMessage(
      userId,
      conversation,
      participants,
      message,
      media,
      replyMessage,
    );

    messageInfo.media = mediaUrls;
    if (replyMessage?.media?.length) {
      const replyMediaUrl = await Promise.all(
        replyMessage?.media?.map((x) => this.MinioService.getPresignedUrl(x)) ??
          [],
      );
      replyMessage.media = replyMediaUrl!;
    }

    await this.emitMessage(
      userId,
      conversation,
      participants,
      messageInfo,
      replyMessage,
    );
  }

  async validateUserPartOfConversation(
    userId: string,
    conversationId: string,
    replyMessageId?: string,
  ) {
    const user = await this.UsersService.getByUserId(userId);
    if (!user) throw new Error('Invalid user');

    // Check If conversationId exists
    const conversation =
      await this.ConversationsService.getWithCreatedBy(conversationId);
    if (!conversation) throw new Error('Invalid conversation');

    // Get participants & Check If user is part of conversation
    const participants =
      await this.ConversationParticipantService.getParticipantsUserDetails(
        conversationId,
      );
    if (!participants) throw new Error('Invalid conversation');

    const partOfConversation = participants.find(
      (participant) => participant.userDetail[0].userId === userId,
    );
    if (!partOfConversation) throw new Error('Invalid conversation');

    // ReplyId check if of same conversation
    let replyMessage: NonLogMessageDocument | undefined;
    if (replyMessageId) {
      // const message = await this.MessageService.find(replyMessageId);
      const message = await this.MessageService.getWithSender(replyMessageId);
      if (!message || !message.conversation?.equals(conversation._id))
        throw new Error('Invalid reply message');
      if (message.messageType === MessageTypes.LOG)
        throw new Error('Invalid reply message');
      replyMessage = message as NonLogMessageDocument;
    }
    return {
      user,
      conversation,
      participants,
      replyMessage,
    };
  }

  async validateMessagePartOfConversation(
    messageId: string,
    conversationId: string,
  ) {
    const message = await this.MessageService.getWithSender(messageId);
    if (!message || !message.conversation?.equals(conversationId))
      throw new Error('Invalid message');
    if (message.messageType === MessageTypes.LOG)
      throw new Error('Invalid message');
    return message as NonLogMessageDocument;
  }

  async createMessage(
    userId: string,
    conversation: ConversationWithCreatedBy,
    participants: ConversationParticipantWithUser[],
    message: string,
    media?: string[],
    replyMessage?: NonLogMessageDocument,
  ) {
    // Code for making seen if user directly sends message without seen
    const lastMessage = await this.MessageService.getLastMessage(
      conversation.id,
    );
    if (lastMessage && !lastMessage.seenBy.includes(userId)) {
      // for removing the previous seen status in the message after pushing a new message
      await this.MessageService.changeMessageStatus(conversation.id, userId);

      const payload: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
        conversationId: conversation.id,
        group: conversation.participants.length > 2 ? true : false,
        messageId: lastMessage.id,
        messageStatus: MessageStatus.SEEN,
        seenBy: [...lastMessage?.seenBy, userId],
      };

      this.SocketService.emitToSocket(
        SocketEvents.STATUS_UPDATE,
        participants,
        payload,
      );
    }

    const user = await this.UsersService.findWhere({ userId });
    let messageInfo = await this.MessageService.save({
      conversation: new Types.ObjectId(conversation.id),
      ...(message ? { content: message } : {}),
      ...(media?.length ? { media } : {}),
      messageStatus: MessageStatus.SENT,
      sender: new Types.ObjectId(user[0]._id),
      seenBy: [userId],
      messageType: media?.length ? MessageTypes.MEDIA : MessageTypes.TEXT,
      ...(replyMessage && {
        repliedMessage: {
          _id: replyMessage._id,
          content: replyMessage.content,
          media: replyMessage.media,
          messageType: replyMessage.messageType,
          repliedTo: replyMessage.sender._id,
          repliedBy: new Types.ObjectId(user[0].id),
        },
      }),
    });

    await this.ConversationsService.update(conversation.id, {
      $set: {
        // MARK
        lastMessage: message ? message : `{${userId}} uploaded media`,
      },
    });

    // Seen & pull
    await this.MessageService.seenMessage(conversation.id, userId);
    return messageInfo;
  }

  async emitMessage(
    userId: string,
    conversation: ConversationWithCreatedBy,
    participants: ConversationParticipantWithUser[],
    message: MessageDocument,
    repliedMessage?: NonLogMessageDocument,
  ) {
    // If the user is in online "notify" that user with message
    const payload: SocketPayloads[SocketEvents.MESSAGE] = {
      messageId: message._id as unknown as string,
      message: message.content,
      media: message.media,
      createdAt: message.createdAt,
      new: conversation.lastMessage ? false : true,
      group: conversation.participants.length > 2 ? true : false,
      name: conversation.name || null,
      conversationId: conversation.id,
      conversationType: conversation.conversationType,
      userId: userId,
      messageType:
        message.messageType === 'media'
          ? MessageTypes.MEDIA
          : MessageTypes.TEXT,
      createdBy: conversation.createdBy.userId,
      participants: participants.map(
        (participant) => participant.userDetail[0].userId,
      ),
      ...(repliedMessage && {
        repliedMessage: {
          _id: repliedMessage._id as unknown as string,
          content: repliedMessage.content,
          media: repliedMessage.media,
          messageType: repliedMessage.messageType,
          repliedBy: userId,
          repliedTo: repliedMessage.sender.userId,
        },
      }),
    };

    const emittedSockets = this.SocketService.emitToSocket(
      SocketEvents.MESSAGE,
      participants,
      payload,
    );
    if (emittedSockets <= 1) return;
    await this.deliverStatusUpdate(message, conversation, participants);
  }

  async deliverStatusUpdate(
    message: MessageDocument,
    conversation: ConversationWithCreatedBy,
    participants: ConversationParticipantWithUser[],
  ) {
    await this.MessageService.getRepository().updateMany(
      {
        _id: message._id,
        messageStatus: { $eq: MessageStatus.SENT },
      },
      {
        $set: { messageStatus: MessageStatus.DELIVERED },
      },
    );
    const payload: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
      conversationId: conversation.id,
      group: conversation.participants.length > 2 ? true : false,
      messageStatus: MessageStatus.DELIVERED,
    };
    this.SocketService.emitToSocket(
      SocketEvents.STATUS_UPDATE,
      participants,
      payload,
    );
  }

  async init(clientId: string, socket: Socket, data: InitializeChatDto) {
    this.SocketStore.remove(clientId);
    this.SocketStore.add(data.userId, clientId, socket);
    await this.UsersService.saveIfNotExists({ userId: data.userId });
    // deliver msg after init
    const { updatedConversation } = await this.markMessageDeliveredAfterOnline(
      data.userId,
    );
    await this.emitDelivered(data.userId, updatedConversation);
  }

  async markMessageDeliveredAfterOnline(userId: string) {
    const conversationInfos =
      await this.ConversationParticipantService.conversationsOfUser(userId);
    const conversations: string[] = conversationInfos.map(
      (conversationInfo) => conversationInfo.conversation,
    );

    const latestMessages =
      await this.MessageService.getLastMessageOfConversations(conversations);

    const toUpdateConversation = latestMessages
      .filter((messages) => messages.user.userId !== userId)
      .map((message) => message._id);

    await this.MessageService.getRepository().updateMany(
      {
        conversation: { $in: toUpdateConversation },
        messageStatus: { $eq: MessageStatus.SENT },
      },
      { $set: { messageStatus: MessageStatus.DELIVERED } },
    );
    return { updatedConversation: toUpdateConversation };
  }

  async emitDelivered(userId: string, toUpdateConversation: string[]) {
    const conversationParticipants =
      await this.ConversationParticipantService.getMultiConvoPartiUserDetails(
        toUpdateConversation,
      );
    conversationParticipants.forEach((conversation) => {
      const payload: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
        conversationId: conversation._id,
        group: conversation.participants.length > 2 ? true : false,
        messageStatus: MessageStatus.DELIVERED,
      };
      this.SocketService.emitToFilteredSocket(
        SocketEvents.STATUS_UPDATE,
        conversation.participants,
        userId,
        payload,
      );
    });
  }

  async seenMessage(clientId: string, data: seenMessageDto) {
    const userId = this.SocketStore.getUserFromSocket(clientId);
    if (!userId) throw new Error('Initiate socket connection');

    const { conversationId } = data;
    const { conversation, participants } =
      await this.validateUserPartOfConversation(userId, conversationId);

    // using the seen logic from the message service
    const updatedMessage = await this.MessageService.seenMessage(
      conversation.id,
      userId,
    );
    await this.MessageService.changeMessageStatus(conversation.id, userId);

    // const messages = await this.MessageService.getLastMessage(conversation.id);
    if (!updatedMessage) return;

    const payload: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
      conversationId: conversationId,
      messageId: updatedMessage.id,
      group: conversation.participants.length > 2 ? true : false,
      messageStatus: MessageStatus.SEEN,
      seenBy: updatedMessage!.seenBy,
    };

    this.SocketService.emitToFilteredSocket(
      SocketEvents.STATUS_UPDATE,
      participants,
      userId,
      payload,
    );
  }

  async createSelfNote(clientId: string) {
    const userId = this.SocketStore.getUserFromSocket(clientId);
    if (!userId) throw new Error('Initiate socket connection');

    const userInfo = (await this.UsersService.findWhere({ userId }))[0];
    if (!userInfo) throw new Error('User not found');

    const conversation = await this.createConversationIfNotExists(userId, [
      userId,
    ]);

    await this.addParticipantsIfNotExists(conversation, [userInfo]);
    return {
      event: SocketEvents.CONVERSATION_INFO,
      data: { conversationId: conversation },
    };
  }

  async toggleTickNote(data: tickNoteDto) {
    const { messageId, conversationId, userId } = data;

    const userInfo = (await this.UsersService.findWhere({ userId }))[0];
    if (!userInfo) throw new Error('Invalid User');

    const { conversation } = await this.validateUserPartOfConversation(
      userId,
      conversationId,
    );
    if (conversation.conversationType !== ConversationType.NOTE)
      throw new Error('Invalid conversation');

    const message = await this.validateMessagePartOfConversation(
      messageId,
      conversationId,
    );

    return await this.MessageService.update(messageId, {
      tick: !message.tick,
    });
  }
}
