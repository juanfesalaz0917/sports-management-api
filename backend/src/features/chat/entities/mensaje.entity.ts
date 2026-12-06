import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Mensaje de texto dentro de una conversación. Se conserva el historial completo. */
@Entity('mensaje')
export class Mensaje {
  @PrimaryGeneratedColumn({ name: 'id_mensaje', type: 'bigint' })
  id!: number;

  @Column({ name: 'id_conversacion', type: 'bigint' })
  idConversacion!: number;

  @Column({ name: 'id_aficionado_emisor', type: 'bigint' })
  idAficionadoEmisor!: number;

  @Column({ type: 'varchar', length: 1000 })
  contenido!: string;

  @Column({ name: 'fecha_envio', type: 'datetime' })
  fechaEnvio!: Date;

  @Column({ type: 'boolean', default: false })
  leido!: boolean;
}
