// Decodes the part of a GTFS-realtime FeedMessage that this app reads.
// Field numbers and enums: https://gtfs.org/documentation/realtime/proto/

const WireType = { VARINT: 0, I64: 1, LEN: 2, I32: 5 };

const Field = {
  FeedMessage: { HEADER: 1, ENTITY: 2 },
  FeedHeader: { TIMESTAMP: 3 },
  FeedEntity: { TRIP_UPDATE: 3 },
  TripUpdate: { TRIP: 1, STOP_TIME_UPDATE: 2 },
  TripDescriptor: { SCHEDULE_RELATIONSHIP: 4, ROUTE_ID: 5 },
  StopTimeUpdate: { ARRIVAL: 2, DEPARTURE: 3, STOP_ID: 4, SCHEDULE_RELATIONSHIP: 5 },
  StopTimeEvent: { TIME: 2 },
};

const TRIP_NOT_RUNNING = new Set([3, 7]); // CANCELED, DELETED
const STOP_SKIPPED = 1;

const MAX_VARINT_BYTES = 10;
const utf8 = new TextDecoder();

function* readFields(bytes) {
  let offset = 0;

  const take = (length) => {
    if (offset + length > bytes.length) throw new Error("Truncated protobuf message");
    const slice = bytes.subarray(offset, offset + length);
    offset += length;
    return slice;
  };

  // Accumulates by multiplication: bitwise operators truncate to 32 bits, and POSIX
  // timestamps need more. Values stay exact up to 2^53.
  const readVarint = () => {
    let value = 0;
    for (let i = 0, scale = 1; i < MAX_VARINT_BYTES; i++, scale *= 128) {
      const [byte] = take(1);
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
    }
    throw new Error("Malformed varint");
  };

  while (offset < bytes.length) {
    const key = readVarint();
    const number = Math.floor(key / 8);
    const wireType = key % 8;
    switch (wireType) {
      case WireType.VARINT: yield { number, wireType, value: readVarint() }; break;
      case WireType.LEN: yield { number, wireType, value: take(readVarint()) }; break;
      case WireType.I64: take(8); break;
      case WireType.I32: take(4); break;
      default: throw new Error(`Unsupported wire type ${wireType}`);
    }
  }
}

const isMessage = (field, number) => field.number === number && field.wireType === WireType.LEN;
const isInteger = (field, number) => field.number === number && field.wireType === WireType.VARINT;

function readEventTime(event) {
  for (const field of readFields(event)) {
    if (isInteger(field, Field.StopTimeEvent.TIME)) return field.value;
  }
  return 0;
}

// A time of 0 means the feed gave none for that stop.
function readStopTime(update) {
  const { ARRIVAL, DEPARTURE, STOP_ID, SCHEDULE_RELATIONSHIP } = Field.StopTimeUpdate;
  let stopId = "", arrival = 0, departure = 0, skipped = false;
  for (const field of readFields(update)) {
    if (isMessage(field, STOP_ID)) stopId = utf8.decode(field.value);
    else if (isMessage(field, ARRIVAL)) arrival = readEventTime(field.value);
    else if (isMessage(field, DEPARTURE)) departure = readEventTime(field.value);
    else if (isInteger(field, SCHEDULE_RELATIONSHIP)) skipped = field.value === STOP_SKIPPED;
  }
  return { stopId, time: departure || arrival, skipped };
}

function readTrip(descriptor) {
  const { ROUTE_ID, SCHEDULE_RELATIONSHIP } = Field.TripDescriptor;
  let routeId = "", running = true;
  for (const field of readFields(descriptor)) {
    if (isMessage(field, ROUTE_ID)) routeId = utf8.decode(field.value);
    else if (isInteger(field, SCHEDULE_RELATIONSHIP)) running = !TRIP_NOT_RUNNING.has(field.value);
  }
  return { routeId, running };
}

function readTripUpdate(update) {
  let trip = { routeId: "", running: true };
  const stopTimes = [];
  for (const field of readFields(update)) {
    if (isMessage(field, Field.TripUpdate.TRIP)) trip = readTrip(field.value);
    else if (isMessage(field, Field.TripUpdate.STOP_TIME_UPDATE)) {
      const { stopId, time, skipped } = readStopTime(field.value);
      if (stopId && !skipped) stopTimes.push({ stopId, time });
    }
  }
  return trip.running && stopTimes.length > 0 ? { routeId: trip.routeId, stopTimes } : null;
}

function readTimestamp(header) {
  for (const field of readFields(header)) {
    if (isInteger(field, Field.FeedHeader.TIMESTAMP)) return field.value;
  }
  return 0;
}

export function parseTripUpdates(bytes) {
  let timestamp = 0;
  const trips = [];
  for (const field of readFields(bytes)) {
    if (isMessage(field, Field.FeedMessage.HEADER)) timestamp = readTimestamp(field.value);
    else if (isMessage(field, Field.FeedMessage.ENTITY)) {
      for (const entityField of readFields(field.value)) {
        const trip = isMessage(entityField, Field.FeedEntity.TRIP_UPDATE) && readTripUpdate(entityField.value);
        if (trip) trips.push(trip);
      }
    }
  }
  return { timestamp, trips };
}
