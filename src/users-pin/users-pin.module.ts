import { Module, Scope } from '@nestjs/common';
import { UsersPinService } from './users-pin.service';
import { UsersPinController } from './users-pin.controller';
import { TenantDatabaseModule } from 'src/tenant-database/tenant-database.module';
import { Connection } from 'mongoose';
import { UserPin, UserPinSchema } from './entities/users-pin.entity';
import { ChatModule } from 'src/chat/chat.module';
import { UsersModule } from 'src/users/users.module';
import { ConversationsModule } from 'src/conversations/conversations.module';

@Module({
  imports: [TenantDatabaseModule, ChatModule, UsersModule, ConversationsModule],
  controllers: [UsersPinController],
  providers: [
    UsersPinService,
    {
      provide: 'UserPinModel',
      scope: Scope.REQUEST,
      inject: ['TENANT_CONNECTION'],
      useFactory: (conn: Connection) => conn.model(UserPin.name, UserPinSchema),
    },
  ],
})
export class UsersPinModule {}
