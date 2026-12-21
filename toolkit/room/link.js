// The link between phones and screen, through the public relay. It reconnects by itself.
//
//   soniphorm/toolkit/room/<code>/in   from each phone: "id name=value ..."
//   soniphorm/toolkit/room/<code>/out  from the screen: {"id": role number}

import { BROKER, loadMqtt } from '../outputs/relay.js?v=29';
import { SETTINGS } from './config.js?v=1';

export async function openLink({ code, listen, onMessage, onState }) {
  try {
    await loadMqtt();
  } catch (error) {
    onState(false, error.message);
    return null;
  }
  const base = `${SETTINGS.TOPIC_ROOT}${code}/`;
  const client = window.mqtt.connect(BROKER, { reconnectPeriod: 2000 });

  client.on('connect', () => {
    client.subscribe(base + listen, (error) => {
      if (error) onState(false, 'Could not listen on the relay: ' + error.message);
      else onState(true, 'Connected to the relay.');
    });
  });
  client.on('message', (topic, payload) => onMessage(payload.toString()));
  client.on('reconnect', () => onState(false, 'Reconnecting to the relay...'));
  client.on('offline', () => onState(false, 'No connection. Check the internet.'));
  client.on('error', (error) => {
    console.warn('Relay problem:', error.message);
    onState(false, 'Connection problem: ' + error.message);
  });

  return {
    // Old messages are useless here, so nothing is queued while disconnected.
    send(name, text) {
      if (client.connected) client.publish(base + name, text, { qos: 0 });
    },
    close() { client.end(); },
  };
}
