import { Test, TestingModule } from '@nestjs/testing';
import { UsersPinService } from './users-pin.service';

describe('UsersPinService', () => {
  let service: UsersPinService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [UsersPinService],
    }).compile();

    service = module.get<UsersPinService>(UsersPinService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
