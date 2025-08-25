import { Injectable } from '@nestjs/common';
import { ContextIdFactory, ModuleRef } from '@nestjs/core';
import { Socket } from 'dgram';
import { ChatService } from 'src/chat/chat.service';
import { SocketService } from 'src/common/socket/socket.service';
import { SocketStore } from 'src/common/socket/socket.store';
import { ConversationParticipantService } from 'src/conversation-participant/conversation-participant.service';
import { ConversationsService } from 'src/conversations/conversations.service';
import { Message } from 'src/messages/entities/message.entity';
import { MessageService } from 'src/messages/messages.service';
import { UsersService } from 'src/users/users.service';

export type ServiceInstances = {
  UsersService: UsersService;
  MessageService: MessageService;
  ConversationsService: ConversationsService;
  ConversationParticipantService: ConversationParticipantService;
  ChatService: ChatService;
  SocketService: SocketService;
  SocketStore: SocketStore;
};
@Injectable()
export class TenantServiceFactory {
  private serviceCache = new Map<string, ServiceInstances>();
  constructor(private readonly moduleRef: ModuleRef) {}

  async getServicesForTenant(tenantId: string): Promise<ServiceInstances> {
    if (this.serviceCache.has(tenantId))
      return this.serviceCache.get(tenantId)!;

    const contextId = ContextIdFactory.create();
    this.moduleRef.registerRequestByContextId({ tenantId }, contextId);
    const definedServices = [
      UsersService,
      MessageService,
      ConversationsService,
      ConversationParticipantService,
      ChatService,
    ];

    const instances = await Promise.all(
      definedServices.map((service) =>
        this.moduleRef.resolve(service, contextId, { strict: false }),
      ),
    );
    const services = definedServices.reduce((acc, service, index) => {
      acc[service.name] = instances[index];
      return acc;
    }, {} as ServiceInstances);

    const tenantSocketStore = new SocketStore();
    services[SocketService.name] = new SocketService(tenantSocketStore);
    services[SocketStore.name] = tenantSocketStore;

    for (const serviceInstance of Object.values(services)) {
      try {
        Reflect.set(
          serviceInstance,
          SocketStore.name,
          services[SocketStore.name],
        );
        Reflect.set(
          serviceInstance,
          SocketService.name,
          services[SocketService.name],
        );
      } catch {}
    }

    this.serviceCache.set(tenantId, services);
    return services;
  }
}
