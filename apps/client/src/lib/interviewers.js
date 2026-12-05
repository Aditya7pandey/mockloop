// Interviewer voices: each persona gets a browser voice that matches them.
import { VOICE_BY_GENDER } from './speech.js';

const GENDER = {
  sofia: 'female', aisha: 'female', priya: 'female', mei: 'female', maya: 'female',
  rahul: 'male', marco: 'male', daniel: 'male', arjun: 'male', dev: 'male',
};

const personaSlug = (persona) => String(persona?.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
const personaGender = (persona) => persona?.gender || GENDER[personaSlug(persona)] || null;

/** speak() options that give a persona a voice matching their gender. */
export function personaVoice(persona) {
  const gender = personaGender(persona);
  return { voiceIndex: persona?.voiceIndex || 0, prefer: gender ? VOICE_BY_GENDER[gender] : undefined };
}
