import { Injectable, OnModuleInit } from '@nestjs/common';
import { ReadStream } from 'fs';
import { Client } from 'minio';

@Injectable()
export class MinioService implements OnModuleInit {
  private minioClient: Client
  private bucket: string = process.env.AWS_BUCKET!

  onModuleInit() {
    this.minioClient = new Client({
      endPoint: process.env.MINIO_ENDPOINT!,
      port: 443,
      useSSL: true,
      accessKey: process.env.AWS_KEY!,
      secretKey: process.env.AWS_SECRET!
    })

    this.ensureBucket()
  }

  private async ensureBucket() {
    const exists = await this.minioClient.bucketExists(this.bucket)
    if (exists) {
      console.log("bucket exists", this.bucket);
    } else {
      this.minioClient.makeBucket(this.bucket, process.env.AWS_REGION!)
    }
  }

  async uploadFile(filename: string, filestream: NodeJS.ReadableStream, mimetype: string) {
    const objectKey = `upload/${filename}`

    await this.minioClient.putObject(this.bucket, objectKey, filestream as unknown as string)

    const url = await this.minioClient.presignedGetObject(this.bucket, objectKey, 6000 * 60, {
      'response-content-type': mimetype
    })

    return {
      // key: objectKey,
      // url: url
      url
    }

  }
}
