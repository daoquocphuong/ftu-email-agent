import type { AppSettings, FTUStudentProfile } from '../types/agent';

export const EMPTY_STUDENT_PROFILE: FTUStudentProfile = {
  fullName: '',
  studentId: '',
  ftuEmail: '',
  phone: '',
  citizenId: '',
  faculty: '',
  className: '',
  bankName: '',
  bankAccount: '',
  gpa: '',
  drlScore: '',
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  aiProvider: 'local',
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  openaiApiKey: '',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o-mini',
  googleClientId: '',
  gmailConnectedEmail: '',
  gmailIncludeCompose: false,
  imapBridgeUrl: 'http://127.0.0.1:8000',
  imapEmail: '',
  autoSpawnAgents: true,
  strictPiiApproval: true,
};
