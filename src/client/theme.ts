import type { Card, Color, LogEvent, ModuleCard, SlotStatus, SpecialKind } from '../engine';

/** All theme text and art lives here: swap this file to re-skin the game. */
export const GAME_NAME = 'Malware';
export const GAME_ICON = '💻';

/** Components share pronouns so sentences read naturally ("tu Batería", "la Pantalla de Ana"). */
export const COLOR_INFO: Record<Color, { module: string; icon: string; hex: string }> = {
  red: { module: 'Batería', icon: '🔋', hex: '#ff5d5d' },
  blue: { module: 'Pantalla', icon: '🖥️', hex: '#4d9bff' },
  green: { module: 'Tarjeta de red', icon: '📶', hex: '#3ddc84' },
  yellow: { module: 'Memoria', icon: '💾', hex: '#ffc83d' },
  wild: { module: 'Chip comodín', icon: '🧩', hex: '#c084fc' },
};

export const SPECIAL_INFO: Record<SpecialKind, { name: string; icon: string; text: string }> = {
  swap: { name: 'Cambio de pieza', icon: '🔄', text: 'Intercambia un componente entre dos computadoras cualesquiera.' },
  steal: { name: 'Hackeo', icon: '🕵️', text: 'Roba un componente de otra computadora.' },
  contagion: { name: 'Red infectada', icon: '🌐', text: 'Pasa tus virus a componentes limpios de otras computadoras.' },
  emp: { name: 'Apagón', icon: '🔌', text: 'Los demás tiran su mano y pierden su próximo turno.' },
  mutiny: { name: 'Cambio de equipo', icon: '💻', text: 'Cambia tu computadora completa por la de otro jugador.' },
};

export const STATUS_LABEL: Record<SlotStatus, string> = {
  healthy: 'Sano',
  infected: 'Infectado',
  protected: 'Protegido',
  immune: 'Encriptado',
};

export function cardTitle(card: Card): string {
  switch (card.kind) {
    case 'module':
      return COLOR_INFO[card.color].module;
    case 'fault':
      return card.color === 'wild' ? 'Virus comodín' : `Virus de ${COLOR_INFO[card.color].module.toLowerCase()}`;
    case 'repair':
      return card.color === 'wild' ? 'Antivirus comodín' : `Antivirus de ${COLOR_INFO[card.color].module.toLowerCase()}`;
    default:
      return SPECIAL_INFO[card.kind].name;
  }
}

export function cardIcon(card: Card): string {
  switch (card.kind) {
    case 'module':
      return COLOR_INFO[card.color].icon;
    case 'fault':
      return '👾';
    case 'repair':
      return '🛡️';
    default:
      return SPECIAL_INFO[card.kind].icon;
  }
}

export function cardText(card: Card): string {
  switch (card.kind) {
    case 'module':
      return card.color === 'wild' ? 'Componente comodín: cuenta como cualquier tipo.' : 'Instálalo en tu computadora.';
    case 'fault':
      return card.color === 'wild' ? 'Infecta cualquier componente rival.' : 'Infecta un componente rival de este color.';
    case 'repair':
      return card.color === 'wild' ? 'Limpia o protege cualquier componente tuyo.' : 'Limpia o protege un componente tuyo de este color.';
    default:
      return SPECIAL_INFO[card.kind].text;
  }
}

export const cardColor = (card: Card): Color | null => ('color' in card ? card.color : null);

export function describeEvent(e: LogEvent, name: (id: string) => string): string {
  const mod = (m: ModuleCard) => COLOR_INFO[m.color].module;
  switch (e.t) {
    case 'install':
      return `${name(e.p)} instaló ${mod(e.card)}.`;
    case 'fault':
      return {
        infected: `${name(e.p)} infectó ${mod(e.module)} de ${name(e.target)}.`,
        destroyed: `${name(e.p)} destruyó ${mod(e.module)} de ${name(e.target)}.`,
        neutralized: `${name(e.p)} rompió la protección de ${mod(e.module)} de ${name(e.target)}.`,
      }[e.result];
    case 'repair':
      return {
        repaired: `${name(e.p)} eliminó el virus de ${mod(e.module)}.`,
        protected: `${name(e.p)} protegió ${mod(e.module)}.`,
        immunized: `${name(e.p)} encriptó ${mod(e.module)}.`,
      }[e.result];
    case 'swap':
      return `${name(e.p)} cambió ${mod(e.a.module)} de ${name(e.a.player)} por ${mod(e.b.module)} de ${name(e.b.player)}.`;
    case 'steal':
      return `${name(e.p)} hackeó a ${name(e.from)} y se llevó ${mod(e.module)}.`;
    case 'contagion':
      return `${name(e.p)} propagó sus virus: ${e.moves.map((m) => `${mod(m.module)} de ${name(m.to)}`).join(', ')}.`;
    case 'emp':
      return `${name(e.p)} provocó un apagón. ¡Todos los demás pierden su mano!`;
    case 'mutiny':
      return `${name(e.p)} cambió de computadora con ${name(e.target)}.`;
    case 'discard':
      return `${name(e.p)} descartó ${e.count} carta${e.count === 1 ? '' : 's'}.`;
    case 'skipped':
      return `${name(e.p)} pierde el turno.`;
    case 'win':
      return `🏆 ${name(e.p)} armó su computadora y gana.`;
  }
}
