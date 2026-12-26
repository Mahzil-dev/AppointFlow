import ical, { ICalCalendarMethod } from 'ical-generator';
import { DateTime } from 'luxon';

export interface CalendarEventInput {
  bookingId: string;
  title: string;
  description: string;
  location: string;
  startTime: Date;
  endTime: Date;
  organizerName: string;
  organizerEmail: string;
  attendeeName: string;
  attendeeEmail: string;
}

/**
 * Generates an RFC 5545 compliant .ics calendar file string for a booking.
 */
export function generateIcsContent(event: CalendarEventInput): string {
  const calendar = ical({
    name: 'AppointFlow Appointment',
    method: ICalCalendarMethod.REQUEST,
  });

  calendar.createEvent({
    id: `booking-${event.bookingId}@appointflow.local`,
    start: event.startTime,
    end: event.endTime,
    summary: event.title,
    description: event.description,
    location: event.location,
    organizer: {
      name: event.organizerName,
      email: event.organizerEmail,
    },
    attendees: [
      {
        name: event.attendeeName,
        email: event.attendeeEmail,
      },
    ],
  });

  return calendar.toString();
}

/**
 * Builds a pre-filled "Add to Google Calendar" URL.
 */
export function buildGoogleCalendarUrl(event: {
  title: string;
  description: string;
  location: string;
  startTime: Date;
  endTime: Date;
}): string {
  const formatGCalDate = (date: Date) =>
    DateTime.fromJSDate(date, { zone: 'utc' }).toFormat("yyyyMMdd'T'HHmmss'Z'");

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${formatGCalDate(event.startTime)}/${formatGCalDate(event.endTime)}`,
    details: event.description,
    location: event.location,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
