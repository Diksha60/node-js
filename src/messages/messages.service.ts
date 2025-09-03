import { forwardRef, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { BaseService } from 'src/common/service/base.service';
import {
  MessageDocument,
  Message,
  MessageStatus,
  MessageTypes,
} from './entities/message.entity';
import { InjectModel } from '@nestjs/mongoose';
import { ConversationsService } from 'src/conversations/conversations.service';
import { ConversationParticipantService } from 'src/conversation-participant/conversation-participant.service';
import { ObjectId } from 'src/conversations/conversations.service';
import { MinioService } from 'src/minio/minio.service';
import { UserDocument } from 'src/users/entities/user.entity';

export type LastMessage = Message &
  ObjectId & {
    createdAt: Date;
    updatedAt: Date;
  };
export type MessageWithSender = MessageDocument & { sender: UserDocument };
@Injectable()
export class MessageService extends BaseService<MessageDocument> {
  constructor(
    @InjectModel(Message.name)
    private readonly MessageModel: Model<MessageDocument>,
    @Inject(forwardRef(() => ConversationsService))
    private readonly ConversationService: ConversationsService,
    @Inject()
    private readonly ConversationParticipantService: ConversationParticipantService,
    @Inject()
    private readonly MinioService: MinioService
  ) {
    super(MessageModel);
  }

  async getPresignedUrlFromObjkey(arr: string[]) {
    if (Array.isArray(arr) && arr.length > 0) {
      const presignedUrls = await Promise.all(
        arr.map((objKey: string) =>
          this.MinioService.getPresignedUrl(objKey),
        ),
      );
      return presignedUrls;
    }
  }

  async fetchMessages(conversationId: string, page?: string, limit?: string) {
    const pageNum = page ? parseInt(page, 10) : 1;
    const limitNum = limit ? parseInt(limit, 10) : 10;
    const offset = (pageNum - 1) * limitNum;

    const basePipeline = [
      {
        $match: { conversation: new Types.ObjectId(conversationId) },
      },
      {
        $lookup: {
          from: 'users',
          localField: 'sender',
          foreignField: '_id',
          as: 'userId',
        },
      },
      {
        $addFields: {
          sender: {
            $arrayElemAt: ['$userId.userId', 0],
          },
        },
      },
      { $project: { conversation: 0 } },
    ];

    const totalCountResult = await this.getRepository()
      .aggregate([...basePipeline, { $count: 'total' }])
      .exec();
    const totalCount = totalCountResult[0]?.total || 0;
    const totalPages = Math.ceil(totalCount / limitNum);

    const newData = await this.getRepository()
      .aggregate([
        {
          $match: { conversation: new Types.ObjectId(conversationId) },
        },
        {
          $lookup: {
            from: 'users',
            localField: 'sender',
            foreignField: '_id',
            as: 'userId',
          },
        },
        {
          $lookup: {
            from: 'users',
            localField: 'repliedMessage.repliedTo',
            foreignField: '_id',
            as: 'repliedTo',
          },
        },
        {
          $addFields: {
            sender: {
              $arrayElemAt: ['$userId.userId', 0],
            },
          },
        },
        {
          $addFields: {
            repliedMessage: {
              $cond: {
                if: { $ifNull: ['$repliedMessage', false] },
                then: {
                  $mergeObjects: [
                    '$repliedMessage',
                    {
                      repliedBy: '$sender',
                      repliedTo: { $arrayElemAt: ['$repliedTo.userId', 0] },
                    },
                  ],
                },
                else: '$repliedMessage',
              },
            },
          },
        },
        {
          $unset: 'userId',
        },
        {
          $sort: { createdAt: -1 },
        },
        {
          $skip: offset,
        },
        {
          $limit: limitNum,
        },
        { $project: { conversation: 0, repliedTo: 0 } },
      ])
      .exec();

    const conversationInfo =
      await this.ConversationService.find(conversationId);
    const group = conversationInfo!.participants.length > 2;

    const messages = await Promise.all(
      newData.map(async (msg) => {
        try {
          const presignedUrl = await this.getPresignedUrlFromObjkey(msg.media)
          if (msg.repliedMessage?.media) {
            const repliedPresignedUrl = await this.getPresignedUrlFromObjkey(msg.repliedMessage.media)
            msg = {
              ...msg,
              repliedMessage: { ...msg.repliedMessage, media: repliedPresignedUrl }
            }
          }
          return { ...msg, media: presignedUrl, }
        } catch (error) {
          new InternalServerErrorException("Failed to assign a presigned url")
          return { ...msg }
        }
      })
    )

    return {
      message: 'Messages fetched',
      data: {
        conversation: conversationId,
        messages: messages.map((data) => ({ ...data, group })),
      },
      pagination: {
        totalCount,
        totalPages,
        currentPage: pageNum,
        perPage: limitNum,
      },
    };
  }

  async seenMessage(conversationId: string, userId: string) {
    // fetching the messages in descending order to pick the latest message
    const messages = await this.getRepository()
      .find({ conversation: new Types.ObjectId(conversationId) })
      .sort({ createdAt: -1 })
      .limit(1)
      .lean();

    // function rto remove the seen status from the previous message after seeing the latest message
    await this.getRepository().updateMany(
      {
        conversation: messages[0].conversation,
        _id: { $ne: messages[0]._id },
      },
      { $pull: { seenBy: userId } },
    );

    // adding the seen status on the latest message of a particular user
    const messagesAfterSeen = await this.getRepository().findByIdAndUpdate(
      {
        _id: messages[0]._id,
      },
      {
        $addToSet: { seenBy: userId },
      },
      { new: true },
    );

    return messagesAfterSeen;
  }

  async changeMessageStatus(conversationId: string, userId: string) {
    const messages = await this.getRepository().aggregate([
      {
        $match: {
          conversation: new Types.ObjectId(conversationId),
          messageStatus: {
            $in: ['delivered', 'sent'],
          },
        },
      },
      {
        $sort: { createdAt: -1 },
      },
      {
        $lookup: {
          from: 'users',
          foreignField: '_id',
          localField: 'sender',
          as: 'user',
        },
      },
      { $unwind: '$user' },
      {
        $match: {
          'user.userId': { $ne: userId },
        },
      },
      {
        $project: {
          _id: 1,
        },
      },
    ]);
    if (!messages.length) return;

    const messageIds = messages.map((doc) => doc._id);

    // adding the seen status on the latest message of a particular user
    await this.getRepository().updateMany(
      { _id: { $in: messageIds } },
      {
        $set: { messageStatus: MessageStatus.SEEN },
      },
    );

    const updatedMessages = await this.getRepository().find({
      _id: { $in: messageIds },
    });
    return updatedMessages;
  }

  async getLastMessage(conversationId: string): Promise<LastMessage> {
    return (
      await this.getRepository().aggregate<LastMessage>([
        {
          $match: {
            conversation: new Types.ObjectId(conversationId),
          },
        },
        {
          $sort: {
            createdAt: -1,
          },
        },
        {
          $limit: 1,
        },
        {
          $addFields: {
            id: { $toString: '$_id' },
          },
        },
      ])
    )[0];
  }
  async getLastMessageOfConversations(conversationIds: string[]) {
    const latestMessages = await this.getRepository().aggregate([
      {
        $match: {
          conversation: {
            $in: conversationIds,
          },
        },
      },
      {
        $sort: { createdAt: -1 },
      },
      {
        $group: {
          _id: '$conversation',
          latestMessage: { $first: '$$ROOT' },
        },
      },
      {
        $lookup: {
          from: 'users',
          foreignField: '_id',
          localField: 'latestMessage.sender',
          as: 'user',
        },
      },
      { $unwind: '$user' },
    ]);
    return latestMessages;
  }

  // this is the endpoint to get all the media messages of a conversation
  async getMediaMessages(conversationId: string, page?: number, limit?: number) {
    const pageNum = page ?? 1;
    const limitNum = limit ?? 10;
    const offset = (pageNum - 1) * limitNum;

    const facetResult = await this.getRepository()
      .aggregate([
        {
          $match: {
            conversation: new Types.ObjectId(conversationId),
            messageType: MessageTypes.MEDIA,
          },
        },
        {
          $facet: {
            metadata: [{ $count: "total" }],
            data: [
              { $sort: { createdAt: -1 } },
              { $skip: offset },
              { $limit: limitNum },
              { $project: { media: 1, _id: 0 } }, // return only media field (array of keys)
            ],
          },
        },
      ])
      .exec();

    const totalCount = facetResult[0]?.metadata[0]?.total || 0;
    const totalPages = Math.ceil(totalCount / limitNum);

    const messages = await Promise.all(
      facetResult[0]?.data.map(async (doc: any) => {
        try {
          const presignedUrls = await this.getPresignedUrlFromObjkey(doc.media)
          return presignedUrls;
        } catch (error) {
          return [];
        }
      }) || [],
    );

    return {
      message: "Media message fetched successfully",
      data: {
        conversation: conversationId,
        media: messages.flat(),
        totalCount,
        totalPages,
        page: pageNum,
        limit: limitNum,
      },
    };
  }


  async getWithSender(messageId: string): Promise<MessageWithSender> {
    return (
      await this.getRepository().aggregate<MessageWithSender>([
        { $match: { _id: new Types.ObjectId(messageId) } },
        {
          $lookup: {
            from: 'users',
            foreignField: '_id',
            localField: 'sender',
            as: 'sender',
          },
        },
        { $unwind: '$sender' },
      ])
    )[0];
  }
}
