import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type UserDocument = User & Document<Types.ObjectId>;

@Schema()
export class User {
  @Prop({ required: true })
  userId: string;
}

export const UserSchema = SchemaFactory.createForClass(User);
