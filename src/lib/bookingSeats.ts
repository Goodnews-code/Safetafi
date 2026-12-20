export const MAX_SEATS = 5;

export interface CoPassenger {
  name: string;
  phone?: string;
}

export function clampSeats(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 1;
  return Math.min(MAX_SEATS, Math.max(1, Math.floor(num)));
}

export function formatCoPassengerList(coPassengers: CoPassenger[] = []): string {
  return coPassengers
    .map((p) => {
      const name = String(p.name || "").trim();
      const phone = String(p.phone || "").trim();
      if (!name && !phone) return "";
      if (name && phone) return `${name} (${phone})`;
      return name || phone;
    })
    .filter(Boolean)
    .join(", ");
}

export function formatBookingDescription(options: {
  seats: number;
  coPassengers?: CoPassenger[];
  notes?: string;
}): string {
  const seats = clampSeats(options.seats);
  const notes = String(options.notes || "").trim();
  const parts: string[] = [];

  if (seats > 1) {
    parts.push(`[${seats} Seats]`);
    const coList = formatCoPassengerList(options.coPassengers);
    if (coList) {
      parts.push(`${seats === 2 ? "Co-passenger" : "Co-passengers"}: ${coList}`);
    }
  }

  if (notes) {
    parts.push(notes);
  }

  return parts.join(" | ");
}

export function parseBookingDescription(description: string | null | undefined): {
  seats: number;
  coPassengers: string[];
  notes: string;
} {
  const raw = String(description || "").trim();
  if (!raw) {
    return { seats: 1, coPassengers: [], notes: "" };
  }

  // Strip optional [muvmonie:...] prefix if present
  const cleaned = raw.replace(/^\[muvmonie:[^\]]+\]\s*/i, "").trim();

  let seats = 1;
  let rest = cleaned;
  const seatMatch = cleaned.match(/^\[(\d+)\s+Seats?\]\s*(?:\|\s*)?/i);
  if (seatMatch) {
    seats = clampSeats(seatMatch[1]);
    rest = cleaned.slice(seatMatch[0].length).trim();
  }

  let coPassengers: string[] = [];
  const noteParts: string[] = [];

  for (const segment of rest.split("|").map((s) => s.trim()).filter(Boolean)) {
    const coMatch = segment.match(/^Co-passengers?:\s*(.+)$/i);
    if (coMatch) {
      coPassengers = coMatch[1]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      noteParts.push(segment);
    }
  }

  return {
    seats,
    coPassengers,
    notes: noteParts.join(" | "),
  };
}
