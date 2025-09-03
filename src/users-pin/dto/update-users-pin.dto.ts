import { PartialType } from '@nestjs/swagger';
import { CreateUsersPinDto } from './create-users-pin.dto';

export class UpdateUsersPinDto extends PartialType(CreateUsersPinDto) {}
