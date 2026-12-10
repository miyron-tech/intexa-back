import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { User } from './entities/user.entity.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  findById(id: string): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  /** Возвращает пользователя вместе с passwordHash (по умолчанию колонка не выбирается). */
  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
  }

  existsByEmail(email: string): Promise<boolean> {
    return this.users.existsBy({ email });
  }

  /** Starter credits come from the free Explorer plan, editable in the admin panel. They carry no paid value. */
  async create(email: string, passwordHash: string, manager?: EntityManager): Promise<User> {
    const users = manager?.getRepository(User) ?? this.users;
    const [starter] = await users.query<{ credits: number }[]>(
      "SELECT credits FROM plans WHERE id='explorer' AND monthly_cents=0",
    );
    return users.save(
      users.create({ email, passwordHash, creditBalance: starter?.credits ?? 0 }),
    );
  }
}
