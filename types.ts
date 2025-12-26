
export enum SessionStatus {
  IDLE = 'IDLE',
  CONNECTING = 'CONNECTING',
  CONNECTED = 'CONNECTED',
  ERROR = 'ERROR',
  CLOSED = 'CLOSED'
}

export interface Message {
  role: 'user' | 'model';
  text: string;
  timestamp: number;
}
