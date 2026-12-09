import { Harvest, canonicalizeSpecies } from '../types';

type RawSpeciesCounts = Record<string, number>;

interface DailySeasonArchiveEntry {
  date: string;
  species: RawSpeciesCounts;
}

/**
 * Verified complete harvest log for the 2024-2025 hunting season (2024-09-15 to 2025-01-30).
 * Sourced directly from the official club season spreadsheet.
 * Note: Hunter names were intentionally omitted as requested.
 * Totals: 238 Anatidi + 39 Altre Specie = 277 total specimens across 99 hunting days.
 */
const RAW_SEASON_2024_2025_DAYS: DailySeasonArchiveEntry[] = [
  { date: '2024-09-15', species: { 'Germano Reale': 1, Alzavola: 1, Codone: 1, Mestolone: 8, Beccaccino: 5, Colombaccio: 8 } },
  { date: '2024-09-16', species: {} },
  { date: '2024-09-18', species: { Alzavola: 1, Mestolone: 3, Beccaccino: 1, Colombaccio: 1 } },
  { date: '2024-09-19', species: { Alzavola: 1 } },
  { date: '2024-09-21', species: {} },
  { date: '2024-09-22', species: {} },
  { date: '2024-09-23', species: { Alzavola: 2, Canapiglia: 1, Colombaccio: 1 } },
  { date: '2024-09-25', species: { Alzavola: 3, Mestolone: 4, Colombaccio: 1 } },
  { date: '2024-09-26', species: { Alzavola: 1, Colombaccio: 1 } },
  { date: '2024-09-28', species: { Alzavola: 2, Mestolone: 1, Beccaccino: 1 } },
  { date: '2024-09-29', species: { Alzavola: 2, Mestolone: 1 } },
  { date: '2024-09-30', species: { Alzavola: 1 } },
  { date: '2024-10-02', species: { Alzavola: 3, Codone: 4, Mestolone: 1, Colombaccio: 1 } },
  { date: '2024-10-03', species: { Alzavola: 49, Mestolone: 1, Moriglione: 3 } },
  { date: '2024-10-05', species: {} },
  { date: '2024-10-06', species: { Alzavola: 1, Codone: 1 } },
  { date: '2024-10-07', species: {} },
  { date: '2024-10-09', species: {} },
  { date: '2024-10-10', species: { Alzavola: 1, Mestolone: 2 } },
  { date: '2024-10-12', species: {} },
  { date: '2024-10-13', species: {} },
  { date: '2024-10-14', species: {} },
  { date: '2024-10-16', species: {} },
  { date: '2024-10-17', species: { Codone: 1, Mestolone: 1 } },
  { date: '2024-10-19', species: { 'Germano Reale': 4, Fischione: 3, Codone: 3, Mestolone: 5 } },
  { date: '2024-10-20', species: { Alzavola: 1 } },
  { date: '2024-10-21', species: {} },
  { date: '2024-10-23', species: { 'Germano Reale': 3, Alzavola: 2, Codone: 1, Mestolone: 2 } },
  { date: '2024-10-24', species: { 'Germano Reale': 1, Alzavola: 3, Mestolone: 2 } },
  { date: '2024-10-26', species: {} },
  { date: '2024-10-27', species: {} },
  { date: '2024-10-28', species: {} },
  { date: '2024-10-30', species: { Alzavola: 5, Folaga: 1 } },
  { date: '2024-10-31', species: {} },
  { date: '2024-11-02', species: { Codone: 1, Beccaccino: 2, Colombaccio: 1 } },
  { date: '2024-11-03', species: {} },
  { date: '2024-11-04', species: {} },
  { date: '2024-11-06', species: { Alzavola: 3 } },
  { date: '2024-11-07', species: { Fischione: 2 } },
  { date: '2024-11-09', species: { 'Germano Reale': 3, Fischione: 1 } },
  { date: '2024-11-10', species: { Alzavola: 1 } },
  { date: '2024-11-11', species: { Alzavola: 2, Fischione: 2 } },
  { date: '2024-11-13', species: { Alzavola: 1, Beccaccino: 2 } },
  { date: '2024-11-14', species: { Alzavola: 2, Codone: 1 } },
  { date: '2024-11-16', species: { Alzavola: 2, Beccaccino: 1 } },
  { date: '2024-11-17', species: { Alzavola: 1 } },
  { date: '2024-11-18', species: {} },
  { date: '2024-11-20', species: { Alzavola: 7, Fischione: 2, Colombaccio: 1 } },
  { date: '2024-11-21', species: {} },
  { date: '2024-11-23', species: { Alzavola: 2, Mestolone: 2 } },
  { date: '2024-11-24', species: {} },
  { date: '2024-11-25', species: {} },
  { date: '2024-11-27', species: {} },
  { date: '2024-11-28', species: { Alzavola: 2, Canapiglia: 1 } },
  { date: '2024-11-30', species: { Alzavola: 1, Mestolone: 1 } },
  { date: '2024-12-01', species: {} },
  { date: '2024-12-02', species: {} },
  { date: '2024-12-04', species: { Mestolone: 1 } },
  { date: '2024-12-05', species: { Alzavola: 2 } },
  { date: '2024-12-07', species: { Alzavola: 3 } },
  { date: '2024-12-08', species: { Alzavola: 9 } },
  { date: '2024-12-09', species: { Canapiglia: 1 } },
  { date: '2024-12-11', species: { Beccaccino: 5, Frullino: 1 } },
  { date: '2024-12-12', species: {} },
  { date: '2024-12-14', species: {} },
  { date: '2024-12-15', species: {} },
  { date: '2024-12-16', species: { Fischione: 3 } },
  { date: '2024-12-18', species: { 'Germano Reale': 1, Mestolone: 1, Beccaccino: 3, Frullino: 1 } },
  { date: '2024-12-19', species: { Alzavola: 1 } },
  { date: '2024-12-21', species: {} },
  { date: '2024-12-22', species: {} },
  { date: '2024-12-23', species: {} },
  { date: '2024-12-25', species: {} },
  { date: '2024-12-26', species: {} },
  { date: '2024-12-28', species: { 'Germano Reale': 2, Alzavola: 2, Canapiglia: 3, Mestolone: 1 } },
  { date: '2024-12-29', species: {} },
  { date: '2024-12-30', species: {} },
  { date: '2025-01-01', species: {} },
  { date: '2025-01-02', species: {} },
  { date: '2025-01-04', species: {} },
  { date: '2025-01-05', species: {} },
  { date: '2025-01-06', species: { Fischione: 1 } },
  { date: '2025-01-08', species: {} },
  { date: '2025-01-09', species: {} },
  { date: '2025-01-11', species: {} },
  { date: '2025-01-12', species: { Alzavola: 4, Canapiglia: 1 } },
  { date: '2025-01-13', species: {} },
  { date: '2025-01-15', species: { Alzavola: 1 } },
  { date: '2025-01-16', species: { Alzavola: 2 } },
  { date: '2025-01-18', species: { Alzavola: 2 } },
  { date: '2025-01-19', species: { Mestolone: 1 } },
  { date: '2025-01-20', species: { Alzavola: 9, Mestolone: 3 } },
  { date: '2025-01-22', species: { Folaga: 1 } },
  { date: '2025-01-23', species: { Alzavola: 1 } },
  { date: '2025-01-25', species: { Alzavola: 2, Fischione: 1 } },
  { date: '2025-01-26', species: {} },
  { date: '2025-01-27', species: {} },
  { date: '2025-01-29', species: { Alzavola: 3 } },
  { date: '2025-01-30', species: {} }
];

const slugifySpecies = (species: string): string =>
  species
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

export const SEASON_2024_2025_HARVESTS: Harvest[] = RAW_SEASON_2024_2025_DAYS.flatMap((day) =>
  Object.entries(day.species)
    .filter(([, count]) => count > 0)
    .map(([rawSpecies, count]) => {
      const species = canonicalizeSpecies(rawSpecies);
      return {
        id: `hist_2024_2025_${day.date}_${slugifySpecies(species)}`,
        date: day.date,
        species,
        count,
        hunterUid: '',
        hunterName: ''
      };
    })
);
