import {
  Injectable,
  NestMiddleware,
  UnauthorizedException,
} from '@nestjs/common';
import { NextFunction } from 'express';

@Injectable()
export class TenantDatabaseMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const tenantId =
      req.headers['origin']
        ?.replaceAll('http://', '')
        .replaceAll('https://', '')
        .replaceAll('.', '') ??
      req.headers['x-tenant-id']?.toString() ??
      process.env.DEFAULT_DB;

    const allowedTenant = JSON.parse(process.env.ALLOWED_TENANT!).map(
      (tenant) =>
        tenant
          .replaceAll('http://', '')
          .replaceAll('https://', '')
          .replaceAll('.', ''),
    );
    if (!allowedTenant.includes(tenantId))
      throw new UnauthorizedException('Invalid tenantId');

    req['tenantId'] = tenantId;
    next();
  }
}
