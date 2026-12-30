/** The Pathways welcome questions, worded once for the form (/welcome) and for the profile. */
export const WELCOME_QUESTIONS = {
  hereFor: 'What brings you to Educatefor.Life?',
  goals: 'What are you working to achieve?',
  growing: 'Which skills do you want to grow?',
  help: 'How can fellow members best help you?',
  offers: 'What could you offer others?',
  matching: 'May we suggest you to fellow members?',
} as const;

/** Asked as the last step of profile setup (/profile/setup), not on /welcome. */
export const CONTRIBUTE_QUESTION = 'How would you like to contribute?';
export const CONTRIBUTE_NOTE_MAX = 1000;
