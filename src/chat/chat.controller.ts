import {
  Body,
  Controller,
  Param,
  Post,
  UnprocessableEntityException,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { ConversationsService } from 'src/conversations/conversations.service';

export class SampleDto {
  name: string;
}
@Controller('chat')
export class ChatController {
  constructor(
    private readonly conversationService: ConversationsService
  ) { }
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
        const allowedExt = ['.png', '.jpg', '.jpeg']
        const fileExt = extname(file.originalname).toLowerCase()

        if (!allowedExt.includes(fileExt))
          return callback(
            new UnprocessableEntityException(`File type {${extname(file.originalname)}} is not supported, Supported file types are {${allowedExt}}`),
            false
          )
        callback(null, true)
      },
      // adding maximum size limit to 8mb
      limits: {
        fileSize: 8 * 1024 * 1024
      }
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

      const paths = files.map(x => x.path)

      const uploaded = await this.conversationService.sendMedia(conversationId, userId, paths)

      return {
        message: "Media uploaded successfully",
        data: uploaded
      };
    } catch (error) {
      console.log("error occured", error);

    }
  }
}
