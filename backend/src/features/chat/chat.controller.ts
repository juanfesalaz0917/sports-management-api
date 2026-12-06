import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { PageResponseDto } from '../../core/pagination/page-response.dto';
import { ChatGateway } from '../../gateways/chat/chat.gateway';
import { ChatService } from './chat.service';
import { extraerToken, toMensajeResponse } from './chat.helpers';
import {
  BuscarDestinatarioQueryDto,
  ConversacionIdParamDto,
  ConversacionResponse,
  CrearConversacionDto,
  DestinatarioResponse,
  EnviarMensajeDto,
  MensajeResponse,
  MensajesQueryDto,
} from './dto/chat.dtos';

/**
 * Endpoints REST del chat. Cada request valida la identidad en ms_security (vía ChatService)
 * y el guard global valida el permiso de la ruta.
 */
@Controller('api/v1/chat')
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly gateway: ChatGateway,
  ) {}

  @Get('destinatarios')
  async buscarDestinatario(
    @Headers('authorization') authorization: string | undefined,
    @Query() query: BuscarDestinatarioQueryDto,
  ): Promise<DestinatarioResponse> {
    const emisor = await this.chatService.resolverEmisor(extraerToken(authorization));
    return this.chatService.buscarDestinatario(emisor, query.correo);
  }

  @Get('conversaciones')
  async listarConversaciones(
    @Headers('authorization') authorization: string | undefined,
  ): Promise<ConversacionResponse[]> {
    const emisor = await this.chatService.resolverEmisor(extraerToken(authorization));
    return this.chatService.listarConversaciones(emisor.aficionadoId);
  }

  /** Crea la conversación con el destinatario o devuelve la existente (`creada` lo indica). */
  @Post('conversaciones')
  async crearConversacion(
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: CrearConversacionDto,
  ): Promise<{ conversacion: ConversacionResponse; creada: boolean }> {
    const emisor = await this.chatService.resolverEmisor(extraerToken(authorization));
    return this.chatService.crearOObtenerConversacion(emisor, dto.correo);
  }

  @Get('conversaciones/:id/mensajes')
  async obtenerMensajes(
    @Headers('authorization') authorization: string | undefined,
    @Param() params: ConversacionIdParamDto,
    @Query() query: MensajesQueryDto,
  ): Promise<PageResponseDto<MensajeResponse>> {
    const emisor = await this.chatService.resolverEmisor(extraerToken(authorization));
    return this.chatService.obtenerMensajes(emisor.aficionadoId, params.id, query);
  }

  @Post('conversaciones/:id/mensajes')
  async enviarMensaje(
    @Headers('authorization') authorization: string | undefined,
    @Param() params: ConversacionIdParamDto,
    @Body() dto: EnviarMensajeDto,
  ): Promise<MensajeResponse> {
    const emisor = await this.chatService.resolverEmisor(extraerToken(authorization));
    const { mensaje, destinoId } = await this.chatService.enviarMensaje(
      emisor.aficionadoId,
      params.id,
      dto.contenido,
    );
    this.gateway.emitirMensaje(params.id, mensaje, emisor.aficionadoId, destinoId);
    return toMensajeResponse(mensaje, emisor.aficionadoId);
  }

  @Patch('conversaciones/:id/leidos')
  async marcarLeidos(
    @Headers('authorization') authorization: string | undefined,
    @Param() params: ConversacionIdParamDto,
  ): Promise<{ marcados: number }> {
    const emisor = await this.chatService.resolverEmisor(extraerToken(authorization));
    const { marcados, destinoId } = await this.chatService.marcarLeidos(emisor.aficionadoId, params.id);
    if (marcados > 0) this.gateway.emitirLectura(params.id, destinoId);
    return { marcados };
  }
}
