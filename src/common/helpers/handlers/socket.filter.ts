import { Catch, ArgumentsHost } from '@nestjs/common';
import { BaseWsExceptionFilter, WsException } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { SocketEvents } from 'src/common/constants/socket-events';
import { CustomLogger } from 'src/config/custom.logger';
import { ZodError } from 'zod';

@Catch(WsException, Error)
export class SocketExceptionFilter extends BaseWsExceptionFilter {
  catch(exception: WsException | Error, host: ArgumentsHost) {
    const ctx = host.switchToWs();
    const client = ctx.getClient<Socket>();
    if (!client) return;

    let payload: string | undefined;

    const logger = new CustomLogger('Socket Filter');
    logger.error(exception);

    if (exception instanceof WsException) {
      const rawError = exception.getError() as any;
      if (rawError instanceof ZodError) {
        payload = `field: ${String(rawError.issues[0].path[0])}, message: '${rawError.issues[0].message}'`;
      } else payload = rawError;
    } else if (exception instanceof Error) {
      payload = exception.message;
    }
    client.emit(SocketEvents.ERROR, {
      message: payload ?? 'Something went wrong',
    });
  }
}
