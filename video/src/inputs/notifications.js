import { staticFile } from 'remotion';

// The words `npm run record` saved from the story server, or null when nothing
// has been recorded.
export const loadNotifications = async () => {
  const response = await fetch(staticFile('generated/notifications.json'));
  return response.ok ? response.json() : null;
};
