import { GAME_ICON, GAME_NAME } from '../client/theme';

export default function CardBack() {
  return (
    <div className="card-back" aria-hidden>
      <span className="back-logo">{GAME_ICON}</span>
      <span className="back-name">{GAME_NAME}</span>
    </div>
  );
}
