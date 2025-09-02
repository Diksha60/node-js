import { Test, TestingModule } from '@nestjs/testing';
import { UsersPinController } from './users-pin.controller';
import { UsersPinService } from './users-pin.service';

describe('UsersPinController', () => {
  let controller: UsersPinController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersPinController],
      providers: [UsersPinService],
    }).compile();

    controller = module.get<UsersPinController>(UsersPinController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
