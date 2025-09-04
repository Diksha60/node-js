import { Inject, Injectable, UseFilters } from '@nestjs/common';
import { CreateUsersPinDto } from './dto/create-users-pin.dto';
import { BaseService } from 'src/common/service/base.service';
import { UserPin, UserPinDocument } from './entities/users-pin.entity';
import { ChatService } from 'src/chat/chat.service';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { UsersService } from 'src/users/users.service';
import { ConversationsService } from 'src/conversations/conversations.service';
import { ErrorToExceptionFilter } from 'src/common/helpers/handlers/error-to-exception.filter';

@Injectable()
export class UsersPinService extends BaseService<UserPinDocument> {
  constructor(
    @InjectModel(UserPin.name)
    private readonly UserPinModel: Model<UserPinDocument>,
    @Inject()
    private readonly chatService: ChatService,
    @Inject()
    private readonly usersService: UsersService,
    @Inject()
    private readonly conversationService: ConversationsService,
  ) {
    super(UserPinModel);
  }

  @UseFilters(new ErrorToExceptionFilter())
  async add(data) {
    const { conversationId, userId } = data;

    const { user, conversation } =
      await this.chatService.validateUserPartOfConversation(
        userId,
        conversationId,
      );
    if (!conversation?.lastMessage) throw Error('Invalid conversation');

    const pins = (await this.findWhere({ user: user._id }))[0];
    if (pins && pins.conversations?.length >= 8) throw Error('Limit exceeded');

    await this.saveIfNotExists(
      { user: user._id },
      {
        $addToSet: {
          conversations: conversation._id,
        },
      },
    );
    return;
  }

  async remove(data) {
    const { conversationId, userId } = data;

    const { user, conversation } =
      await this.chatService.validateUserPartOfConversation(
        userId,
        conversationId,
      );
    if (!conversation?.lastMessage) throw Error('Invalid conversation');

    const pins = (await this.findWhere({ user: user._id }))[0];
    if (!pins) throw Error('Invalid pin');
    if (pins?.conversations?.length <= 0) throw Error('Limit exceeded');

    await this.saveIfNotExists(
      { user: user._id },
      {
        $pull: {
          conversations: conversation._id,
        },
      },
      { upsert: false },
    );
  }

  async fetch(data) {
    const { userId } = data;

    const user = await this.usersService.getByUserId(userId);
    if (!user) throw new Error('Invalid user');

    const conversations = await this.findWhere({ user: user._id });
    const conversationIds = conversations[0]?.conversations.map(
      (convo) => convo._id as unknown as string,
    );

    const fetched = await this.conversationService.getFormatted(
      userId,
      conversationIds || [],
    );
    return fetched;
  }
}
