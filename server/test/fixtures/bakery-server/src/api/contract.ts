/** What the screens and the server agree on. Only the Worker edits this file. */
export interface Bread {
  id: number;
  name: string;
  price: number;
  sold_out: number;
}

export interface Booking {
  id: number;
  name: string;
  phone: string;
  day: string;
  /** Bread name → how many. */
  items: Record<string, number>;
  created_at: string;
}

export interface NewBooking {
  name: string;
  phone: string;
  day: string;
  items: Record<string, number>;
}
