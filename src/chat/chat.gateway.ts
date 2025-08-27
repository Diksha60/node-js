/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Types } from 'mongoose';
import { UseFilters, UseInterceptors } from '@nestjs/common';
import { ZodValidationPipe } from 'src/common/pipes/zod-validation/zod-validation.pipe';
import {
  createConversationSchema,
  initializeChatSchema,
  seenMessageSchema,
  sendMessageSchema,
} from './chat.validator';
import type {
  InitializeChatDto,
  CreateConversationDto,
  SendMessageDto,
  seenMessageDto,
} from './chat.validator';
import { SocketExceptionFilter } from 'src/common/helpers/handlers/socket.filter';
import { CustomLogger } from 'src/config/custom.logger';
import {
  MessageStatus,
  MessageTypes,
} from 'src/messages/entities/message.entity';
import {
  SocketEvents,
  SocketPayloads,
} from 'src/common/constants/socket-events';
import { TenantDatabaseInterceptor } from 'src/tenant-database/tenant-database.interceptor';
import { ConversationType } from 'src/conversations/entities/conversation.entity';
import { ServiceInstances } from 'src/tenant-database/tenant-database.service';

const logger = new CustomLogger('Chat Gateway');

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
export class ChatGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  handleDisconnect(@ConnectedSocket() client: Socket) {
    // Remove user from online pool
    if (
      !client.data?.tenantServices ||
      !client.data?.tenantServices?.SocketStore
    )
      return;
    const { SocketStore } = client.data.tenantServices as ServiceInstances;
    logger.debug(`[disconnected] ${client.id}`);
    SocketStore.remove(client.id);
  }

  @SubscribeMessage('init')
  async init(
    @MessageBody(
      new ZodValidationPipe(
        initializeChatSchema,
        (error) => new WsException(error),
      ),
    )
    data: InitializeChatDto,
    @ConnectedSocket() client: Socket,
  ) {
    logger.log(`[connected] socket: ${client.id}, userId: ${data.userId}`);
    const { ChatService } = client.data.tenantServices as ServiceInstances;
    return await ChatService.init(client.id, client, data);
  }

  @SubscribeMessage('createConversation')
  async createConversation(
    @MessageBody(
      new ZodValidationPipe(
        createConversationSchema,
        (error) => new WsException(error),
      ),
    )
    data: CreateConversationDto,
    @ConnectedSocket() client: Socket,
  ) {
    const { ChatService } = client.data.tenantServices as ServiceInstances;
    return await ChatService.createConversation(client.id, data);
  }

  @SubscribeMessage('sendMessage')
  async sendMessage(
    @MessageBody(
      new ZodValidationPipe(
        sendMessageSchema,
        (error) => new WsException(error),
      ),
    )
    data: SendMessageDto,
    @ConnectedSocket() client: Socket,
  ) {
    const { ChatService } = client.data.tenantServices as ServiceInstances;
    return await ChatService.sendMessage(client.id, data);
  }

  @SubscribeMessage('seenMessage')
  async seenMessage(
    @MessageBody(
      new ZodValidationPipe(
        seenMessageSchema,
        (error) => new WsException(error),
      ),
    )
    data: seenMessageDto,
    @ConnectedSocket() client: Socket,
  ) {
    const {
      MessageService,
      ConversationParticipantService,
      SocketStore,
      ConversationsService,
      SocketService,
    } = client.data.tenantServices as ServiceInstances;

    const userId = SocketStore.getUserFromSocket(client.id);
    if (!userId) throw new WsException('Initiate socket connection');

    const { conversationId } = data;

    // Check If conversationId exists
    const conversation = await ConversationsService.find(conversationId);
    if (!conversation)
      throw new WsException('No any conversation with such id found');

    // Get participants of conversation
    const participants =
      await ConversationParticipantService.getParticipantsExcludingSelf(
        conversationId,
        userId,
      );

    if (!participants) throw new WsException('Invalid conversation');

    // using the seen logic from the message service
    const updatedMessage = await MessageService.seenMessage(
      conversation.id,
      userId,
    );
    await MessageService.changeMessageStatus(conversation.id, userId);

    const messages = await MessageService.getLastMessage(conversation.id);

    const payload: SocketPayloads[SocketEvents.STATUS_UPDATE] = {
      conversationId: conversationId,
      messageId: messages.id,
      group: conversation.participants.length > 2 ? true : false,
      messageStatus: MessageStatus.SEEN,
      seenBy: updatedMessage!.seenBy,
    };

    SocketService.emitToSocket(
      SocketEvents.STATUS_UPDATE,
      participants,
      payload,
    );
  }
}
