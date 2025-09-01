import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { TenantServiceFactory } from './tenant-database.service';
import { Socket } from 'socket.io';
import { WsException } from '@nestjs/websockets';
import sanitizeHtml from 'sanitize-html';

@Injectable()
export class TenantDatabaseInterceptor implements NestInterceptor {
  constructor(private readonly tenantServiceFactory: TenantServiceFactory) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const wsCtx = context.switchToWs();
    const client = wsCtx.getClient<Socket>();
    const tenantId =
      client.handshake.headers['origin']
        ?.replaceAll('http://', '')
        .replaceAll('https://', '')
        .replaceAll('.', '') ??
      client.handshake.auth['x-tenant-id'] ??
      client.handshake.headers['x-tenant-id'] ??
      process.env.DEFAULT_DB;

    const allowedTenant = JSON.parse(process.env.ALLOWED_TENANT!).map(
      (tenant) =>
        tenant
          .replaceAll('http://', '')
          .replaceAll('https://', '')
          .replaceAll('.', ''),
    );
    if (!allowedTenant.includes(tenantId))
      throw new WsException('Invalid tenantId');

    const wsCtxData = wsCtx.getData();
    if (wsCtxData && wsCtxData.message) {
      wsCtxData.message = sanitizeHtml(wsCtxData.message, {
        allowedTags: ['b', 'i', 'em', 'strong', 'a', 'br', 'p'],
        allowedAttributes: {
          a: ['href'],
        },
        allowedSchemes: ['http', 'https'],
        disallowedTagsMode: 'escape',
      });
    }
    const services =
      await this.tenantServiceFactory.getServicesForTenant(tenantId);

    client.data.tenantServices = services;
    return next.handle();
  }
}
