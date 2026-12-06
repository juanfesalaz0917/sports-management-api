import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { PageResponseDto, toPage } from '../../core/pagination/page-response.dto';
import { Aficionado } from '../aficionados/entities/aficionado.entity';
import { ChatSecurityClient } from './chat-security.client';
import {
  ConversacionResponse,
  DestinatarioResponse,
  MAX_LONGITUD_MENSAJE,
  MensajeResponse,
  MensajesQueryDto,
  UsuarioSeguridad,
} from './dto/chat.dtos';
import { Conversacion } from './entities/conversacion.entity';
import { Mensaje } from './entities/mensaje.entity';
import { nombreVisible, toMensajeResponse } from './chat.helpers';

/** Identidad de quien usa el chat: usuario de seguridad + su perfil de aficionado en negocio. */
export interface EmisorChat {
  token: string;
  usuario: UsuarioSeguridad;
  aficionadoId: number;
}

/**
 * Reglas del chat (HU-GH-01). Lo comparten el controlador REST y el gateway WebSocket,
 * así que ambos canales aplican exactamente las mismas validaciones.
 */
@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(Conversacion)
    private readonly conversaciones: Repository<Conversacion>,
    @InjectRepository(Mensaje)
    private readonly mensajes: Repository<Mensaje>,
    @InjectRepository(Aficionado)
    private readonly aficionados: Repository<Aficionado>,
    private readonly security: ChatSecurityClient,
  ) {}

  /** Valida el token contra ms_security y exige perfil de aficionado. */
  async resolverEmisor(token: string): Promise<EmisorChat> {
    const usuario = await this.security.obtenerUsuarioActual(token);
    const aficionado = await this.aficionados.findOne({ where: { usuarioId: usuario.id } });
    if (!aficionado) {
      throw new ForbiddenException(
        'Su cuenta no tiene perfil de hincha. Agregue un equipo favorito o un método de pago en su perfil',
      );
    }
    await this.completarNombre(aficionado, usuario.name);
    return { token, usuario, aficionadoId: Number(aficionado.id) };
  }

  async buscarDestinatario(emisor: EmisorChat, correo: string): Promise<DestinatarioResponse> {
    const { aficionado, usuario } = await this.resolverDestinatario(emisor, correo);
    return {
      aficionadoId: Number(aficionado.id),
      nombre: nombreVisible(aficionado),
      roles: usuario.roles,
    };
  }

  /**
   * Inicia una conversación con el dueño del correo, o continúa la existente.
   * `creada` indica si se insertó una conversación nueva.
   */
  async crearOObtenerConversacion(
    emisor: EmisorChat,
    correo: string,
  ): Promise<{ conversacion: ConversacionResponse; creada: boolean }> {
    const { aficionado } = await this.resolverDestinatario(emisor, correo);
    const destinoId = Number(aficionado.id);
    const [menor, mayor] = [emisor.aficionadoId, destinoId].sort((a, b) => a - b);

    let conversacion = await this.buscarPorPar(menor, mayor);
    let creada = false;
    if (!conversacion) {
      try {
        conversacion = await this.conversaciones.save(
          this.conversaciones.create({ idAficionado1: menor, idAficionado2: mayor }),
        );
        creada = true;
      } catch (error) {
        // Carrera: otra petición creó el par entre la consulta y el insert.
        conversacion = await this.buscarPorPar(menor, mayor);
        if (!conversacion) throw error;
      }
    }
    return { conversacion: await this.toConversacionResponse(conversacion, emisor.aficionadoId), creada };
  }

  async listarConversaciones(aficionadoId: number): Promise<ConversacionResponse[]> {
    const conversaciones = await this.conversaciones.find({
      where: [{ idAficionado1: aficionadoId }, { idAficionado2: aficionadoId }],
    });
    const respuestas = await Promise.all(
      conversaciones.map((c) => this.toConversacionResponse(c, aficionadoId)),
    );
    // Más reciente primero (último mensaje o, si no hay, la fecha de creación).
    const fecha = (c: ConversacionResponse) => new Date(c.ultimoMensaje?.fechaEnvio ?? c.creadaEn).getTime();
    return respuestas.sort((a, b) => fecha(b) - fecha(a));
  }

  async obtenerMensajes(
    aficionadoId: number,
    conversacionId: number,
    query: MensajesQueryDto,
  ): Promise<PageResponseDto<MensajeResponse>> {
    await this.exigirParticipante(conversacionId, aficionadoId);
    const [lista, total] = await this.mensajes.findAndCount({
      where: { idConversacion: conversacionId },
      order: { id: 'DESC' },
      skip: query.page * query.size,
      take: query.size,
    });
    return toPage(
      lista.map((m) => toMensajeResponse(m, aficionadoId)),
      total,
      query,
    );
  }

  /** Guarda un mensaje. Devuelve el mensaje y el otro participante (para notificarlo en tiempo real). */
  async enviarMensaje(
    aficionadoId: number,
    conversacionId: number,
    contenido: string,
  ): Promise<{ mensaje: Mensaje; destinoId: number }> {
    const texto = typeof contenido === 'string' ? contenido.trim() : '';
    if (!texto) throw new BadRequestException('No se permite enviar mensajes vacíos');
    if (texto.length > MAX_LONGITUD_MENSAJE) {
      throw new BadRequestException(`El mensaje no puede superar ${MAX_LONGITUD_MENSAJE} caracteres`);
    }

    const conversacion = await this.exigirParticipante(conversacionId, aficionadoId);
    const mensaje = await this.mensajes.save(
      this.mensajes.create({
        idConversacion: conversacionId,
        idAficionadoEmisor: aficionadoId,
        contenido: texto,
        fechaEnvio: new Date(),
        leido: false,
      }),
    );
    return { mensaje, destinoId: this.otroParticipante(conversacion, aficionadoId) };
  }

  /** Marca como leídos los mensajes que recibió quien consulta. */
  async marcarLeidos(
    aficionadoId: number,
    conversacionId: number,
  ): Promise<{ marcados: number; destinoId: number }> {
    const conversacion = await this.exigirParticipante(conversacionId, aficionadoId);
    const resultado = await this.mensajes.update(
      { idConversacion: conversacionId, leido: false, idAficionadoEmisor: Not(aficionadoId) },
      { leido: true },
    );
    return {
      marcados: resultado.affected ?? 0,
      destinoId: this.otroParticipante(conversacion, aficionadoId),
    };
  }

  private async resolverDestinatario(
    emisor: EmisorChat,
    correo: string,
  ): Promise<{ aficionado: Aficionado; usuario: UsuarioSeguridad }> {
    const usuario = await this.security.buscarUsuarioPorCorreo(emisor.token, correo);
    if (!usuario) {
      throw new NotFoundException('El destinatario no está disponible: no existe un usuario con ese correo');
    }
    const aficionado = await this.aficionados.findOne({ where: { usuarioId: usuario.id } });
    if (!aficionado) {
      throw new NotFoundException('El destinatario no está disponible: no es hincha ni jugador registrado');
    }
    if (Number(aficionado.id) === emisor.aficionadoId) {
      throw new BadRequestException('No puede iniciar una conversación consigo mismo');
    }
    await this.completarNombre(aficionado, usuario.name);
    return { aficionado, usuario };
  }

  /** Un perfil sin nombre (o con el genérico "Usuario N") toma el nombre de la cuenta de seguridad. */
  private async completarNombre(aficionado: Aficionado, nombreCuenta: string): Promise<void> {
    const generico = !aficionado.apellido && /^(Usuario \d+)?$/.test(aficionado.nombre?.trim() ?? '');
    if (!generico || !nombreCuenta) return;
    aficionado.nombre = nombreCuenta;
    await this.aficionados.update({ id: aficionado.id }, { nombre: nombreCuenta });
  }

  private buscarPorPar(menor: number, mayor: number): Promise<Conversacion | null> {
    return this.conversaciones.findOne({ where: { idAficionado1: menor, idAficionado2: mayor } });
  }

  private async exigirParticipante(conversacionId: number, aficionadoId: number): Promise<Conversacion> {
    const conversacion = await this.conversaciones.findOne({ where: { id: conversacionId } });
    if (!conversacion) throw new NotFoundException(`Conversación ${conversacionId} no encontrada`);
    if (!this.esParticipante(conversacion, aficionadoId)) {
      throw new ForbiddenException('Solo los participantes pueden acceder a esta conversación');
    }
    return conversacion;
  }

  private esParticipante(conversacion: Conversacion, aficionadoId: number): boolean {
    return aficionadoId === Number(conversacion.idAficionado1) || aficionadoId === Number(conversacion.idAficionado2);
  }

  /** Id del otro participante. Solo se invoca tras comprobar que quien consulta participa. */
  private otroParticipante(conversacion: Conversacion, aficionadoId: number): number {
    return aficionadoId === Number(conversacion.idAficionado1)
      ? Number(conversacion.idAficionado2)
      : Number(conversacion.idAficionado1);
  }

  private async toConversacionResponse(
    conversacion: Conversacion,
    consultorId: number,
  ): Promise<ConversacionResponse> {
    const otroId = this.otroParticipante(conversacion, consultorId);
    const [otro, ultimo, noLeidos] = await Promise.all([
      this.aficionados.findOne({ where: { id: otroId } }),
      this.mensajes.findOne({ where: { idConversacion: conversacion.id }, order: { id: 'DESC' } }),
      this.mensajes.count({
        where: { idConversacion: conversacion.id, leido: false, idAficionadoEmisor: Not(consultorId) },
      }),
    ]);
    return {
      id: Number(conversacion.id),
      creadaEn: conversacion.fechaCreacion,
      otroUsuario: { aficionadoId: otroId, nombre: nombreVisible(otro, otroId) },
      ultimoMensaje: ultimo ? toMensajeResponse(ultimo, consultorId) : null,
      noLeidos,
    };
  }
}
