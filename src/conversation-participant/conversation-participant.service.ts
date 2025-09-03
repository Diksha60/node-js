import { Injectable } from '@nestjs/common';
import { BaseService } from 'src/common/service/base.service';
import {
  ConversationParticipant,
  ConversationParticipantDocument,
} from './entities/conversation-participant.entity';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Types } from 'mongoose';
import { User } from 'src/users/entities/user.entity';

export type MultipleConversationParticipantUserDetails = {
  _id: string;
  participants: ConversationParticipantWithUser[];
};
export type ConversationParticipantWithUser = ConversationParticipant & {
  userDetail: User[];
};
@Injectable()
export class ConversationParticipantService extends BaseService<ConversationParticipantDocument> {
  constructor(
    @InjectModel(ConversationParticipant.name)
    private readonly ConversationParticipantModel: Model<ConversationParticipantDocument>,
  ) {
    super(ConversationParticipantModel);
  }

  async getParticipantsExcludingSelf(conversationId: string, userId: string) {
    const participants = await this.getRepository().aggregate([
      {
        $match: {
          conversation: new Types.ObjectId(conversationId),
        },
      },
      {
        $lookup: {
          from: 'users',
          localField: 'user',
          foreignField: '_id',
          as: 'userDetail',
        },
      },
      {
        $match: {
          'userDetail.userId': { $ne: userId },
        },
      },
    ]);

    return participants;
  }

  async getParticipantsUserDetails(
    conversationId: string,
  ): Promise<ConversationParticipantWithUser[]> {
    return await this.getRepository().aggregate<ConversationParticipantWithUser>(
      [
        {
          $match: {
            conversation: new Types.ObjectId(conversationId),
          },
        },
        {
          $lookup: {
            from: 'users',
            localField: 'user',
            foreignField: '_id',
            as: 'userDetail',
          },
        },
      ],
    );
  }

  async getMultiConvoPartiUserDetails(
    conversationId: string[],
  ): Promise<MultipleConversationParticipantUserDetails[]> {
    return await this.getRepository().aggregate<MultipleConversationParticipantUserDetails>(
      [
        {
          $match: {
            conversation: {
              $in: conversationId.map((cid) => new Types.ObjectId(cid)),
            },
          },
        },
        {
          $lookup: {
            from: 'users',
            localField: 'user',
            foreignField: '_id',
            as: 'userDetail',
          },
        },
        {
          $group: {
            _id: '$conversation',
            participants: { $push: '$$ROOT' },
          },
        },
      ],
    );
  }

  async getPastConversation(allParticipants) {
    const conversationParticipants = await this.getRepository().aggregate([
      {
        $lookup: {
          from: 'users',
          localField: 'user',
          foreignField: '_id',
          as: 'userDetails',
        },
      },
      { $unwind: '$userDetails' },
      {
        $group: {
          _id: '$conversation',
          userDetails: { $push: '$userDetails' },
          userIds: { $addToSet: '$userDetails.userId' },
        },
      },
      { $match: { $expr: { $setEquals: ['$userIds', allParticipants] } } },
      {
        $project: {
          _id: 0,
          conversation: '$_id',
          userDetails: 1,
          userIds: 1,
        },
      },
    ]);
    return conversationParticipants;
  }

  async conversationsOfUser(userId: string) {
    const conversationInfos = await this.getRepository().aggregate([
      {
        $lookup: {
          from: 'users',
          localField: 'user',
          foreignField: '_id',
          as: 'userDetails',
        },
      },
      { $unwind: '$userDetails' },
      {
        $group: {
          _id: '$conversation',
          userDetails: { $push: '$userDetails' },
          userIds: { $addToSet: '$userDetails.userId' },
        },
      },
      { $match: { userIds: userId } },
      {
        $project: {
          _id: 0,
          conversation: '$_id',
          userDetails: 1,
          userIds: 1,
        },
      },
    ]);
    return conversationInfos;
  }
}
