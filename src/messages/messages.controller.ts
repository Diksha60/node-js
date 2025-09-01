import {
  fetchMessageValidator,
} from './message.validator';
import { MessageService } from './messages.service';
import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import mongoose from 'mongoose';
import { ApiQuery } from '@nestjs/swagger';
import { UsersService } from 'src/users/users.service';
import { ConversationsService } from 'src/conversations/conversations.service';

@Controller('messages')
export class MessagesController {
  constructor(
    @Inject()
    private readonly messagesService: MessageService,
    @Inject()
    private readonly userService: UsersService,
    @Inject()
    private readonly conversationService: ConversationsService,
  ) { }

  @Get(':conversationId')
  @ApiQuery({
    name: 'page',
    required: false,
    description: 'Page number',
    example: '1',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    example: '10',
    description: 'Number of data to be fetched',
  })
  async findAll(
    @Param('conversationId') conversationId: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
  ) {
    const data = { conversationId, page, limit };
    const parsedData = await fetchMessageValidator(
      this.conversationService.getRepository(),
    ).safeParseAsync(data);
    if (!parsedData.success) {
      throw new BadRequestException(parsedData.error.flatten().fieldErrors);
    }

    return this.messagesService.fetchMessages(
      parsedData.data.conversationId,
      String(parsedData.data.page),
      String(parsedData.data.limit),
    );
  }

  @Delete()
  async dropDb() {
    await mongoose.connect(process.env.DATABASE_URL!);

    const db = mongoose.connection.db;

    await db?.dropCollection('conversations');
    await db?.dropCollection('messages');
    await db?.dropCollection('conversationparticipants');
    await db?.dropCollection('users');
    return {
      message: 'All four collection dropped successfully',
    };
  }

  @Get('/media/:conversationId')
  @ApiQuery({
    name: 'page',
    required: false,
    description: 'Page number',
    example: '1',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    example: '10',
    description: 'Number of data to be fetched',
  })
  async fetchMediaMessage(
    @Param('conversationId') conversationId: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number
  ) {

    return this.messagesService.getMediaMessages(conversationId, page, limit)

  }
}
