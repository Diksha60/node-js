/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */ import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Types } from 'mongoose';
import { UseFilters, UseInterceptors } from '@nestjs/common';
import { SocketExceptionFilter } from 'src/common/helpers/handlers/socket.filter';
import {
  MessageStatus,
  MessageTypes,
} from 'src/messages/entities/message.entity';
import {
  type leaveConversationDto,
  leaveConversationSchema,
  type removeParticipantDto,
  removeParticipantSchema,
  renameConversationSchema,
  type addParticipantsDto,
  type renameConversationDto,
  addParticipantsSchema,
} from 'src/chat/chat.validator';
import {
  LogMessageTypes,
  SocketEvents,
  SocketPayloads,
} from 'src/common/constants/socket-events';
import { TenantDatabaseInterceptor } from 'src/tenant-database/tenant-database.interceptor';
import { UserDocument } from 'src/users/entities/user.entity';
import { ServiceInstances } from 'src/tenant-database/tenant-database.service';
import { ZodValidationPipe } from 'src/common/pipes/zod-validation/zod-validation.pipe';

@UseFilters(new SocketExceptionFilter())
@WebSocketGateway({
  port: Number(process.env.PORT),
  cors: {
    origin: '*',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
    allowedHeaders: '*',
  },
})
@UseInterceptors(TenantDatabaseInterceptor)
export class ConversationsGateway {
  @WebSocketServer()
  server: Server;

  @SubscribeMessage('addParticipants')
  async addParticipants(
    @MessageBody(
      new ZodValidationPipe(
        addParticipantsSchema,
        (error) => new WsException(error),
      ),
    ) // AddParticipantsValidationPipe
    data: addParticipantsDto,
    @ConnectedSocket() client: Socket,
  ) {
    const {
      MessageService,
      ConversationParticipantService,
      SocketStore,
      ConversationsService,
      UsersService,
      SocketService,
    } = client.data.tenantServices as ServiceInstances;

    const currentUser = SocketStore.getUserFromSocket(client.id);
    if (!currentUser) throw new WsException('Initiate socket connection');

    const { participants, conversationId } = data;

    const currentUserDetails = await UsersService.getRepository().findOne({
      userId: currentUser,
    });
    if (!currentUserDetails) throw new WsException('No such user found');

    // Check If conversationId exists
    const conversation =
      await ConversationsService.getWithCreatedBy(conversationId);
    if (!conversation)
      throw new WsException('No any conversation with such id found');
    if (conversation.conversationType !== 'group')
      throw new WsException('Cannot add participants in private conversation');

    // finding mongoose userId of the user
    const allParticipants = [...participants];

    const currentParticipants = await ConversationParticipantService.findWhere({
      conversation: conversation._id,
      user: currentUserDetails._id,
    });
    if (currentParticipants.length <= 0)
      throw new WsException('Invalid conversation');

    const participantsDetails =
      await ConversationParticipantService.getParticipantsUserDetails(
        conversationId,
      );
    if (!participants || participants.length <= 0)
      throw new WsException('Invalid conversation');

    const partOfConversation = participantsDetails.find(
      (participant) => participant.userDetail[0].userId === currentUser,
    );
    if (!partOfConversation) throw new WsException('Invalid conversation');

    const usersInfo = await UsersService.findWhere({
      userId: { $in: allParticipants },
    });
    const participantsInfo = await ConversationParticipantService.findWhere({
      conversation: conversation._id,
    });

    const newParticipantsUserInfo = usersInfo.filter((userInfo) =>
      participantsInfo.every(
        (participantInfo) =>
          participantInfo.user.toString() !== userInfo._id.toString(),
      ),
    );

    const newUserInfo: UserDocument[] = [];
    if (allParticipants.length !== usersInfo.length) {
      const addNewUsers = await UsersService.addNewUsers(
        allParticipants,
        usersInfo,
      );
      newUserInfo.push(...addNewUsers);
    }

    const allNewParticipants = [...newUserInfo, ...newParticipantsUserInfo];
    if (allNewParticipants.length <= 0) return;

    const conversationParticipant =
      await ConversationParticipantService.saveMany(
        allNewParticipants.map((participant) => ({
          conversation: conversation._id,
          user: participant._id,
        })),
      );
    await ConversationsService.update(conversation.id, {
      $addToSet: {
        participants: conversationParticipant,
      },
    });
    const newUsersId = allNewParticipants.map(
      (newParticipants) => newParticipants.userId,
    );
    const lastMsg = `{${currentUser}} added {${newUsersId.join(', ')}} to the conversation`;
    const logMsg = await MessageService.save({
      conversation: new Types.ObjectId(conversationId),
      sender: currentUserDetails._id,
      content: lastMsg,
      messageType: MessageTypes.LOG,
      messageStatus: MessageStatus.SENT,
      seenBy: [currentUser],
    });

    const lastMessage = await MessageService.getLastMessage(conversationId);

    await MessageService.seenMessage(conversationId, currentUser);

    await MessageService.changeMessageStatus(conversationId, currentUser);

    await ConversationsService.update(conversationId, {
      $addToSet: {
        participants: conversationParticipant,
      },
      $set: {
        // MARK
        lastMessage: lastMsg,
      },
    });

    const payload: SocketPayloads[SocketEvents.LOG_MESSAGE] = {
      conversationId: conversationId,
      createdAt: logMsg.createdAt as unknown as string,
      group: conversation.participants.length > 2 ? true : false,
      message: logMsg.content,
      messageType: MessageTypes.LOG,
      new: true,
      userId: currentUser,
      name: conversation?.name ?? null,
      participants: [
        ...new Set([
          ...participantsDetails.map(
            (participantDetail) => participantDetail.userDetail[0].userId,
          ),
          ...participants.map((participant) => participant.toString()),
        ]),
      ],
      createdBy: conversation.createdBy.userId,
      logMessageType: LogMessageTypes.ADD_PARTICIPANTS,
      changedParticipants: newUsersId,
      conversationType: conversation.conversationType,
    };

    const participantsToEmit =
      await ConversationParticipantService.getParticipantsUserDetails(
        conversationId,
      );
    const emittedSockets = SocketService.emitToSocket(
      SocketEvents.LOG_MESSAGE,
      participantsToEmit,
      payload,
    );

    if (emittedSockets <= 0) return;

    const changed = await MessageService.getRepository().updateMany(
      {
        _id: lastMessage._id,
        messageStatus: { $ne: MessageStatus.SEEN },
      },
      {
        $set: { messageStatus: MessageStatus.DELIVERED },
      },
    );

    const payloadd: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
      conversationId: conversationId,
      group: participants.length > 2 ? true : false,
      messageStatus: MessageStatus.DELIVERED,
    };

    SocketService.emitToSocket(
      SocketEvents.STATUS_UPDATE,
      participantsToEmit,
      payloadd,
    );
  }

  @SubscribeMessage('leaveConversation')
  async leaveConversation(
    @MessageBody(
      new ZodValidationPipe(
        leaveConversationSchema,
        (error) => new WsException(error),
      ),
    )
    data: leaveConversationDto,
    @ConnectedSocket() client: Socket,
  ) {
    const {
      MessageService,
      ConversationParticipantService,
      SocketStore,
      ConversationsService,
      SocketService,
    } = client.data.tenantServices as ServiceInstances;

    const currentUser = SocketStore.getUserFromSocket(client.id);
    if (!currentUser) throw new WsException('Initiate socket connection');

    const { conversationId } = data;
    const conversation =
      await ConversationsService.getWithCreatedBy(conversationId);
    if (!conversation) throw new WsException('Invalid conversation');

    const participants =
      await ConversationParticipantService.getParticipantsUserDetails(
        conversationId,
      );

    if (!participants) throw new WsException('Invalid conversation');

    const lastMessage = await MessageService.getLastMessage(conversationId);

    if (lastMessage && !lastMessage.seenBy.includes(currentUser)) {
      await MessageService.changeMessageStatus(conversationId, currentUser);

      const payload: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
        conversationId: conversationId,
        group: participants.length > 2 ? true : false,
        messageId: lastMessage._id as unknown as string,
        messageStatus: MessageStatus.SEEN,
        seenBy: [...lastMessage.seenBy, currentUser],
      };

      SocketService.emitToFilteredSocket(
        SocketEvents.STATUS_UPDATE,
        participants,
        currentUser,
        payload,
      );
    }

    // using the service to leave the conversation
    const { conversation: currentConversation, message: currentMessage } =
      await ConversationsService.leaveConversation(conversationId, currentUser);

    // const lastMsg = await MessageService.getLastMessage(conversationId);

    await MessageService.seenMessage(conversationId, currentUser);

    const payload: SocketPayloads[SocketEvents.LOG_MESSAGE] = {
      conversationId: conversationId,
      createdAt: currentMessage.createdAt as unknown as string,
      group: participants.length > 2 ? true : false,
      message: currentMessage.content,
      messageType: currentMessage.messageType,
      new: false,
      userId: currentUser,
      name: currentConversation?.name ?? null,
      participants: participants
        .map((participantDetail) => participantDetail.userDetail[0].userId)
        .filter((item) => item !== currentUser),
      createdBy: currentConversation.createdBy.userId,
      logMessageType: LogMessageTypes.LEAVE_CONVERSATION,
      changedParticipants: [currentUser],
      conversationType: currentConversation.conversationType,
    };

    const emittedSockets = SocketService.emitToFilteredSocket(
      SocketEvents.LOG_MESSAGE,
      participants,
      currentUser,
      payload,
    );

    if (emittedSockets <= 0) return;

    const changed = await MessageService.getRepository().updateMany(
      {
        _id: currentMessage._id,
        messageStatus: { $ne: MessageStatus.SEEN },
      },
      {
        $set: { messageStatus: MessageStatus.DELIVERED },
      },
    );

    const payloadd: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
      conversationId: conversationId,
      group: participants.length > 2 ? true : false,
      messageStatus: MessageStatus.DELIVERED,
    };
    SocketService.emitToSocket(
      SocketEvents.STATUS_UPDATE,
      participants,
      payloadd,
    );
  }

  // socket event for admin to remove the conversation participants
  @SubscribeMessage('removeParticipant')
  async removeParticipant(
    @MessageBody(
      new ZodValidationPipe(
        removeParticipantSchema,
        (error) => new WsException(error),
      ),
    )
    data: removeParticipantDto,
    @ConnectedSocket() client: Socket,
  ) {
    const {
      MessageService,
      ConversationParticipantService,
      SocketStore,
      ConversationsService,
      SocketService,
    } = client.data.tenantServices as ServiceInstances;

    const { participantId, conversationId } = data;

    const currentUser = SocketStore.getUserFromSocket(client.id);
    if (!currentUser) throw new WsException('Initiate socket connection');

    const conversation =
      await ConversationsService.getWithCreatedBy(conversationId);
    if (!conversation) throw new WsException('Invalid conversation');

    const participants =
      await ConversationParticipantService.getParticipantsUserDetails(
        conversationId,
      );
    if (!participants) throw new WsException('Invalid conversation');

    const lastMessage = await MessageService.getLastMessage(conversationId);

    if (lastMessage && !lastMessage.seenBy.includes(currentUser)) {
      await MessageService.changeMessageStatus(conversationId, currentUser);

      const payload: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
        conversationId: conversationId,
        group: participants.length > 2 ? true : false,
        messageId: lastMessage?._id as unknown as string,
        messageStatus: MessageStatus.SEEN,
        seenBy: [...lastMessage?.seenBy, currentUser],
      };

      SocketService.emitToSocket(
        SocketEvents.STATUS_UPDATE,
        participants,
        payload,
      );
    }

    const { message: currentMessage, conversation: currentConversation } =
      await ConversationsService.removeParticipant(
        conversationId,
        currentUser,
        participantId,
      );

    await MessageService.seenMessage(conversationId, currentUser);

    const payload: SocketPayloads[SocketEvents.LOG_MESSAGE] = {
      conversationId: conversationId,
      createdAt: currentMessage.createdAt as unknown as string,
      group: participants.length > 2 ? true : false,
      message: currentMessage.content,
      messageType: currentMessage.messageType,
      new: false,
      userId: currentUser,
      participants: participants
        .map((participantDetail) => participantDetail.userDetail[0].userId)
        .filter((item) => item !== participantId),
      name: currentConversation?.name ?? null,
      createdBy: currentConversation?.createdBy.userId,
      logMessageType: LogMessageTypes.REMOVE_PARTICIPANT,
      changedParticipants: [participantId],
      conversationType: currentConversation.conversationType,
    };

    const emittedSockets = SocketService.emitToSocket(
      SocketEvents.LOG_MESSAGE,
      participants,
      payload,
    );

    if (emittedSockets <= 0) return;

    const changed = await MessageService.getRepository().updateMany(
      {
        _id: currentMessage._id,
        messageStatus: { $ne: MessageStatus.SEEN },
      },
      {
        $set: { messageStatus: MessageStatus.DELIVERED },
      },
    );

    const payloadd: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
      conversationId: conversationId,
      group: participants.length > 2 ? true : false,
      messageStatus: MessageStatus.DELIVERED,
    };
    SocketService.emitToSocket(
      SocketEvents.STATUS_UPDATE,
      participants,
      payloadd,
    );
  }

  @SubscribeMessage('renameConversation')
  async renameConversation(
    @MessageBody(
      new ZodValidationPipe(
        renameConversationSchema,
        (error) => new WsException(error),
      ),
    )
    data: renameConversationDto,
    @ConnectedSocket() client: Socket,
  ) {
    const {
      MessageService,
      ConversationParticipantService,
      SocketStore,
      ConversationsService,
      SocketService,
    } = client.data.tenantServices as ServiceInstances;

    const { name, conversationId } = data;

    const currentUser = SocketStore.getUserFromSocket(client.id);

    if (!currentUser) throw new WsException('Initiate socket connection');

    const conversation =
      await ConversationsService.getWithCreatedBy(conversationId);

    const participants =
      await ConversationParticipantService.getParticipantsUserDetails(
        conversationId,
      );

    if (!participants) throw new WsException('Invalid conversation');
    // const lastMessage = await MessageService.getLastMessage(conversationId);

    const lastMessage = await MessageService.getRepository()
      .findOne({ conversation: new Types.ObjectId(conversationId) })
      .sort({ createdAt: -1 })
      .lean();

    if (lastMessage && !lastMessage.seenBy.includes(currentUser)) {
      await MessageService.changeMessageStatus(conversationId, currentUser);

      const payload: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
        conversationId: conversationId,
        group: conversation.participants.length > 2 ? true : false,
        messageId: lastMessage._id as unknown as string,
        messageStatus: MessageStatus.SEEN,
        seenBy: [...lastMessage.seenBy, currentUser],
      };

      SocketService.emitToSocket(
        SocketEvents.STATUS_UPDATE,
        participants,
        payload,
      );
    }

    const renamedConversationInfo =
      await ConversationsService.renameConversation(
        conversationId,
        currentUser,
        name,
      );

    const lastMsg = await MessageService.getRepository()
      .findOne({ conversation: new Types.ObjectId(conversationId) })
      .sort({ createdAt: -1 })
      .lean();

    await MessageService.seenMessage(conversationId, currentUser);

    const payload: SocketPayloads[SocketEvents.LOG_MESSAGE] = {
      conversationId: conversationId,
      createdAt: renamedConversationInfo.message
        ?.createdAt as unknown as string,
      group: participants.length > 2 ? true : false,
      message: renamedConversationInfo.message?.content,
      messageType: renamedConversationInfo.message?.messageType,
      new: true,
      userId: currentUser,
      name,
      participants: participants.map(
        (participantDetail) => participantDetail.userDetail[0].userId,
      ),
      createdBy: renamedConversationInfo.conversation?.createdBy?.userId,
      logMessageType: LogMessageTypes.RENAME_CONVERSATION,
      changedParticipants: [],
      conversationType: renamedConversationInfo.conversation.conversationType,
    };

    const emittedSockets = SocketService.emitToSocket(
      SocketEvents.LOG_MESSAGE,
      participants,
      payload,
    );

    if (emittedSockets <= 0) return;

    if (!lastMsg) return;
    const changed = await MessageService.getRepository().updateMany(
      {
        _id: lastMsg._id,
        messageStatus: { $ne: MessageStatus.SEEN },
      },
      {
        $set: { messageStatus: MessageStatus.DELIVERED },
      },
    );

    const payloadd: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
      conversationId: conversationId,
      group: participants.length > 2 ? true : false,
      messageStatus: MessageStatus.DELIVERED,
    };
    SocketService.emitToSocket(
      SocketEvents.STATUS_UPDATE,
      participants,
      payloadd,
    );
  }
}
