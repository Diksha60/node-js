import {
  Body,
  Controller,
  InternalServerErrorException,
  Param,
  Patch,
  Post,
  UnprocessableEntityException,
  UploadedFiles,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { ConversationsService } from 'src/conversations/conversations.service';
import { ChatService } from './chat.service';
import {
  type tickNoteBodyDto,
  type tickNoteParamDto,
  tickNoteParamSchema,
  tickNoteBodySchema,
} from './chat.validator';
import { ZodValidationPipe } from 'src/common/pipes/zod-validation/zod-validation.pipe';
import { ErrorToExceptionFilter } from 'src/common/helpers/handlers/error-to-exception.filter';

export class SampleDto {
  name: string;
}
@Controller('chat')
@UseFilters(new ErrorToExceptionFilter())
export class ChatController {
  constructor(
    private readonly conversationService: ConversationsService,
    private readonly chatService: ChatService,
  ) {}
  @UseInterceptors(
    FilesInterceptor('files', 5, {
      storage: diskStorage({
        destination: './upload',
        filename: (req, file, callback) => {
          const uniqueSuffix =
            Date.now() + '-' + Math.round(Math.random() * 1e9);
          callback(null, uniqueSuffix + extname(file.originalname));
        },
      }),
      fileFilter(req, file, callback) {
        const allowedExt = ['.png', '.jpg', '.jpeg'];
        const allowedMime = ['image/png', 'image/jpg', 'image/jpeg'];
        const fileExt = extname(file.originalname).toLowerCase();
        const fileMime = file.mimetype;

        if (!allowedMime.includes(fileMime) || !allowedExt.includes(fileExt)) {
          return callback(
            new UnprocessableEntityException('Invalid file type.'),
            false,
          );
        }
        callback(null, true);
      },
      // adding maximum size limit to 8mb
      limits: {
        fileSize: 8 * 1024 * 1024,
      },
    }),
  )
  @Post('upload/:conversationId/:userId')
  async uploadFile(
    @Param('conversationId') conversationId: string,
    @Param('userId') userId: string,
    @UploadedFiles() files: Array<Express.Multer.File>,
  ) {
    try {
      if (!files || files.length === 0) {
        throw new UnprocessableEntityException('File could not be uploaded');
      }

      const uploaded = await this.conversationService.uploadMediaFiles(
        conversationId,
        userId,
        files,
      );

      return {
        message: 'Media uploaded successfully',
        data: uploaded,
      };
    } catch (error) {
      if (error instanceof Error) {
        throw new InternalServerErrorException(error.message);
      } else {
        throw new InternalServerErrorException(error);
      }
    }
  }

  @Patch('toggleTick/:messageId')
  async toogleTickNote(
    @Param('messageId', new ZodValidationPipe(tickNoteParamSchema))
    messageId: tickNoteParamDto,
    @Body(new ZodValidationPipe(tickNoteBodySchema)) data: tickNoteBodyDto,
  ) {
    const message = await this.chatService.toggleTickNote({
      ...data,
      messageId,
    });
    return {
      message: 'Chat toggled successfully',
      data: { _id: message?._id, tick: message?.tick },
    };
  }
}
