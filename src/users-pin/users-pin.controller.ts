import {
  Controller,
  Get,
  Post,
  Param,
  Delete,
  UseFilters,
} from '@nestjs/common';
import { UsersPinService } from './users-pin.service';
import { CreateUsersPinDto } from './dto/create-users-pin.dto';
import { UpdateUsersPinDto } from './dto/update-users-pin.dto';

@Controller('users-pin')
@UseFilters()
export class UsersPinController {
  constructor(private readonly usersPinService: UsersPinService) {}

  @Post(':userId/:conversationId')
  async create(
    @Param('userId') userId: string,
    @Param('conversationId') conversationId: string,
  ) {
    await this.usersPinService.add({ userId, conversationId });
    return {
      message: 'Conversation pinned successfully',
    };
  }

  @Delete(':userId/:conversationId')
  async remove(
    @Param('userId') userId: string,
    @Param('conversationId') conversationId: string,
  ) {
    await this.usersPinService.remove({ userId, conversationId });
    return {
      message: 'Conversation unpinned successfully',
    };
  }

  @Get(':userId')
  async get(@Param('userId') userId: string) {
    const data = await this.usersPinService.fetch({ userId });
    return {
      message: 'Conversation Fetched',
      data: data,
    };
  }
}
