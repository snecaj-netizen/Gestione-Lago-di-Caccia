export interface UserProfile {
  uid: string;
  email: string;
  username?: string;
  password?: string;
  passwordHash?: string;
  hasPassword?: boolean;
  displayName: string;
  role: 'admin' | 'socio' | 'quotista';
  isActive: boolean;
  assignedDaysOfWeek: number[]; // Array of 0-6
  birthDate?: string; // YYYY-MM-DD
  fontSize?: number; // User font zoom percentage (default: 100)
  seasonalQuota?: number;
  seasonalQuotas?: Record<string, number>; // Map of seasonKey (e.g. '2026/2027') -> quota in €
  bio?: string;
  location?: string;
  photoURL?: string;
  createdAt?: string;
}

export interface PhotoItem {
  url: string;
  caption?: string;
}

export interface HuntingPhoto {
  id: string;
  images: PhotoItem[];
  date: string;
  userUid: string;
  userName: string;
  createdAt: string;
  albumCaption?: string;
  url?: string; // Legacy field
  caption?: string; // Legacy field
}

export interface SeasonDateConfig {
  seasonStart: string;
  seasonEnd: string;
}

export interface LakeSettings {
  latitude: number;
  longitude: number;
  seasonStart: string;
  seasonEnd: string;
  activeSeason?: string;
  seasonConfigs?: Record<string, SeasonDateConfig>;
  weekdaySeasonQuotas?: Record<number, number>;
}

export interface HuntingTime {
  id: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  season?: string;
}

export interface HuntingDay {
  id: string; // YYYY-MM-DD
  date: string;
  assignedToUid: string;
  assignedToName: string;
  type: 'socio' | 'quotista';
  notes?: string;
  overrideQuota?: number;
  excluded?: boolean;
}

export interface Transaction {
  id: string;
  date: string;
  type: 'entrata' | 'uscita' | 'trasferimento';
  category: string;
  amount: number;
  description?: string;
  createdBy: string;
  huntingDayId?: string;
  payerUid?: string;
  payerName?: string;
  memberUid?: string;
  memberName?: string;
  season?: string;
}

export interface Harvest {
  id: string;
  date: string;
  species: string;
  count: number;
  hunterUid: string;
  hunterName: string;
}

export interface BudgetItem {
  id: string;
  label: string;
  amount: number;
  type: 'entrata' | 'uscita';
  season?: string;
}

export interface Recipe {
  id: string;
  title: string;
  description: string;
  ingredients: string[];
  instructions: string;
  imageUrl?: string;
  authorUid: string;
  authorName: string;
  createdAt: string;
  category: string;
  courseType: 'Antipasto' | 'Primo' | 'Secondo' | 'Altro';
}

export interface HourlyForecast {
  time: string;
  temp: number;
  windSpeed: number;
  windDirection: string;
  rainProb: number;
  rainAmount: number;
  condition: string;
}

export interface WeatherData {
  date: string;
  temp: number;
  tempMin: number;
  condition: string;
  windSpeed: number;
  windDirection: string;
  rainProb: number;
  rainAmount: number;
  icon: string;
  moonPhase: string;
  sunrise?: string;
  sunset?: string;
  moonrise?: string;
  moonset?: string;
  moonIllumination?: number;
  isMoonPresent?: boolean;
  hourly: HourlyForecast[];
}

export interface Notification {
  id: string;
  title: string;
  body: string;
  type: 'harvest' | 'transaction' | 'system' | 'photo';
  targetUid: string;
  read: boolean;
  createdAt: string;
  link?: string;
  metadata?: any;
}

export interface HuntingLimit {
  id: string;
  species: string;
  dailyLimit: number;
  seasonalLimit: number;
  huntingPeriod?: string;
  notes?: string;
  isDeroga?: boolean;
  season?: string;
  updatedAt: string;
}

export interface TesserinoEntry {
  id: string;
  date: string; // YYYY-MM-DD
  species: string;
  count: number;
  season?: string;
  createdAt: string;
}

export interface RegulationSummary {
  id?: string;
  rules: string[];
  datesAndPeriods: string[];
  allowedSpecies: string[];
  generalInfo: string[];
  updatedAt: string;
}

export const canonicalizeSpecies = (speciesName: string | undefined | null): string => {
  if (!speciesName) return '';
  const trimmed = speciesName.trim().replace(/\s+/g, ' ');
  const lower = trimmed.toLowerCase();
  if (lower === 'germano' || lower === 'germano reale' || lower.includes('germano')) {
    return 'Germano Reale';
  }
  if (lower === 'gallinella' || lower === "gallinella d'acqua" || lower === "gallinella d’acqua" || lower.includes('gallinella')) {
    return "Gallinella d'acqua";
  }
  return trimmed;
};

