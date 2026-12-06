import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Aficionado } from '../aficionados/entities/aficionado.entity';
import { ChatGateway } from '../../gateways/chat/chat.gateway';
import { ChatController } from './chat.controller';
import { ChatSecurityClient } from './chat-security.client';
import { ChatService } from './chat.service';
import { Conversacion } from './entities/conversacion.entity';
import { Mensaje } from './entities/mensaje.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Conversacion, Mensaje, Aficionado])],
  controllers: [ChatController],
  providers: [ChatService, ChatSecurityClient, ChatGateway],
  exports: [ChatService],
})
export class ChatModule {}
