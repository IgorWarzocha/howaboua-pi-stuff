export const LAN_VOICE_BROWSER_EVENTS_SCRIPT = String.raw`
function connectBrowserEvents({ client, connection, activity, activityState, activityText }) {
  client.on('connection', (event) => {
    const online = event.state === 'connected';
    const label = online ? 'Connected' : 'Reconnecting';
    connection.classList.toggle('online', online);
    connection.title = label;
    connection.lastElementChild.textContent = label;
  });
  client.on('activity', (command) => {
    if (command.state === 'working') {
      activity.hidden = false;
      activityState.textContent = 'Working…';
      activityText.textContent = '';
    } else if (command.state === 'waiting') {
      activity.hidden = false;
      activityState.textContent = 'Waiting for you';
      activityText.textContent = typeof command.text === 'string' ? command.text : '';
    } else if (command.state === 'settled' && typeof command.text === 'string' && command.text) {
      activity.hidden = false;
      activityState.textContent = '';
      activityText.textContent = command.text;
    } else {
      activity.hidden = true;
      activityState.textContent = '';
      activityText.textContent = '';
    }
  });
}
`;
