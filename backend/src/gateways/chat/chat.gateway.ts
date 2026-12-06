import { Logger, UsePipes, ValidationPipe } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { ChatSecurityClient } from '../../features/chat/chat-security.client';
import { ChatService, EmisorChat } from '../../features/chat/chat.service';
import { salaDe, toMensajeResponse } from '../../features/chat/chat.helpers';
import { ConversacionWsDto, EnviarMensajeWsDto } from '../../features/chat/dto/chat.dtos';
import { Mensaje } from '../../features/chat/entities/mensaje.entity';

/** Permiso que debe tener el usuario para conectarse al chat (ver BusinessOperationsPermissions). */
const PERMISO_CHAT = { method: 'GET', url: '/api/v1/chat/conversaciones' };

/**
 * Chat en tiempo real (Socket.IO, namespace /chat).
 *
 * Conexión: el cliente envía su JWT en `auth.token`. El servidor lo valida en ms_security,
 * verifica el permiso de chat y une el socket a la sala `aficionado:<id>`.
 *
 * Eventos cliente -> servidor:
 *   - `mensaje:enviar`      { conversacionId, contenido }  -> ack { ok, mensaje }
 *   - `conversacion:leida`  { conversacionId }             -> ack { ok, marcados }
 * Eventos servidor -> cliente:
 *   - `conectado`        { aficionadoId }
 *   - `mensaje:nuevo`    { conversacionId, mensaje }   (a emisor y receptor)
 *   - `mensajes:leidos`  { conversacionId }            (al emisor original)
 *
 * El remitente nunca viene del cliente: se toma de la sesión autenticada.
 */
@WebSocketGateway({
  namespace: '/chat',
  cors: {
    origin: process.env.FRONTEND_URL?.split(',').map((o) => o.trim()) ?? '*',
  },
})
export class ChatGateway implements OnGatewayConnection {
  private readonly logger = new Logger(ChatGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly chatService: ChatService,
    private readonly security: ChatSecurityClient,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const token = this.tokenDe(client);
    if (!token) return this.rechazar(client, 'Token no proporcionado');

    try {
      const permitido = await this.security.tienePermiso(token, PERMISO_CHAT.method, PERMISO_CHAT.url);
      if (!permitido) return this.rechazar(client, 'No tiene permiso para usar el chat');

      const emisor = await this.chatService.resolverEmisor(token);
      client.data.emisor = emisor;
      await client.join(salaDe(emisor.aficionadoId));
      client.emit('conectado', { aficionadoId: emisor.aficionadoId });
      this.logger.log(`Chat: aficionado ${emisor.aficionadoId} conectado (socket ${client.id})`);
    } catch (error) {
      const mensaje = error instanceof Error ? error.message : 'Sesión no válida';
      this.rechazar(client, mensaje);
    }
  }

  @SubscribeMessage('mensaje:enviar')
  @UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
  async enviarMensaje(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: EnviarMensajeWsDto,
  ): Promise<{ ok: true; mensaje: unknown }> {
    const emisor = this.emisorDe(client);
    const { mensaje, destinoId } = await this.chatService.enviarMensaje(
      emisor.aficionadoId,
      body.conversacionId,
      body.contenido,
    );
    this.emitirMensaje(body.conversacionId, mensaje, emisor.aficionadoId, destinoId);
    return { ok: true, mensaje: toMensajeResponse(mensaje, emisor.aficionadoId) };
  }

  @SubscribeMessage('conversacion:leida')
  @UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
  async marcarLeida(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: ConversacionWsDto,
  ): Promise<{ ok: true; marcados: number }> {
    const emisor = this.emisorDe(client);
    const { marcados, destinoId } = await this.chatService.marcarLeidos(emisor.aficionadoId, body.conversacionId);
    if (marcados > 0) this.emitirLectura(body.conversacionId, destinoId);
    return { ok: true, marcados };
  }

  /** Publica un mensaje nuevo a emisor y receptor (también lo usa el controlador REST). */
  emitirMensaje(conversacionId: number, mensaje: Mensaje, emisorId: number, destinoId: number): void {
    if (!this.server) return;
    this.server.to(salaDe(emisorId)).emit('mensaje:nuevo', {
      conversacionId,
      mensaje: toMensajeResponse(mensaje, emisorId),
    });
    this.server.to(salaDe(destinoId)).emit('mensaje:nuevo', {
      conversacionId,
      mensaje: toMensajeResponse(mensaje, destinoId),
    });
  }

  /** Avisa al emisor original que sus mensajes fueron leídos (doble check). */
  emitirLectura(conversacionId: number, emisorOriginalId: number): void {
    this.server?.to(salaDe(emisorOriginalId)).emit('mensajes:leidos', { conversacionId });
  }

  private emisorDe(client: Socket): EmisorChat {
    const emisor = client.data.emisor as EmisorChat | undefined;
    if (!emisor) throw new WsException('Sesión de chat no establecida');
    return emisor;
  }

  private tokenDe(client: Socket): string | null {
    const auth = client.handshake.auth as { token?: unknown } | undefined;
    const bruto = typeof auth?.token === 'string' ? auth.token : client.handshake.headers.authorization;
    if (typeof bruto !== 'string') return null;
    const token = bruto.startsWith('Bearer ') ? bruto.slice(7).trim() : bruto.trim();
    return token || null;
  }

  private rechazar(client: Socket, motivo: string): void {
    client.emit('chat:error', { message: motivo });
    client.disconnect(true);
  }
}
