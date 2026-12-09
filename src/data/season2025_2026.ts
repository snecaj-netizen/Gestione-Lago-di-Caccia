import { Harvest, canonicalizeSpecies } from '../types';

type RawSpeciesCounts = Record<string, number>;

interface DailySeasonArchiveEntry {
  date: string;
  species: RawSpeciesCounts;
}

/**
 * Verified complete harvest log for the 2025-2026 hunting season (2025-09-21 to 2026-01-31).
 * Sourced directly from the official club season spreadsheet & charts.
 * Note: Hunter names were intentionally omitted as requested.
 * Totals: 256 Anatidi + 43 Altre Specie = 299 total specimens across 95 hunting days.
 */
const RAW_SEASON_2025_2026_DAYS: DailySeasonArchiveEntry[] = [
  { date: '2025-09-21', species: { 'Germano Reale': 2, Alzavola: 3, Mestolone: 4, Beccaccino: 10, Colombaccio: 10 } },
  { date: '2025-09-22', species: {} },
  { date: '2025-09-24', species: { 'Germano Reale': 1, Alzavola: 9, Mestolone: 6 } },
  { date: '2025-09-25', species: { Codone: 6, Mestolone: 6 } },
  { date: '2025-09-27', species: { 'Germano Reale': 2, Alzavola: 2, Beccaccino: 2 } },
  { date: '2025-09-28', species: { 'Germano Reale': 2 } },
  { date: '2025-09-29', species: {} },
  { date: '2025-10-01', species: { 'Germano Reale': 1, Alzavola: 2 } },
  { date: '2025-10-02', species: { 'Germano Reale': 3, Alzavola: 2 } },
  { date: '2025-10-04', species: { Alzavola: 3 } },
  { date: '2025-10-05', species: { Alzavola: 4 } },
  { date: '2025-10-06', species: { Alzavola: 1, Mestolone: 1 } },
  { date: '2025-10-08', species: { Alzavola: 3 } },
  { date: '2025-10-09', species: {} },
  { date: '2025-10-11', species: { Alzavola: 2 } },
  { date: '2025-10-12', species: { Alzavola: 2, Beccaccino: 2 } },
  { date: '2025-10-13', species: { Alzavola: 1 } },
  { date: '2025-10-15', species: { Alzavola: 2, Mestolone: 2, Beccaccino: 5, Frullino: 3 } },
  { date: '2025-10-16', species: {} },
  { date: '2025-10-18', species: {} },
  { date: '2025-10-19', species: { Alzavola: 1, Beccaccino: 2, Colombaccio: 1 } },
  { date: '2025-10-20', species: { Alzavola: 1, Mestolone: 1 } },
  { date: '2025-10-22', species: { Alzavola: 3, Fischione: 2 } },
  { date: '2025-10-23', species: { Alzavola: 5, Mestolone: 2 } },
  { date: '2025-10-25', species: { Alzavola: 4 } },
  { date: '2025-10-26', species: { Alzavola: 2, Mestolone: 1, Beccaccino: 1 } },
  { date: '2025-10-27', species: { 'Germano Reale': 1, Alzavola: 2, Mestolone: 1, Beccaccino: 2 } },
  { date: '2025-10-29', species: { Alzavola: 3 } },
  { date: '2025-10-30', species: { Alzavola: 18, Mestolone: 2 } },
  { date: '2025-11-01', species: { "Gallinella d'acqua": 1 } },
  { date: '2025-11-02', species: {} },
  { date: '2025-11-03', species: { Alzavola: 2 } },
  { date: '2025-11-05', species: { Fischione: 3 } },
  { date: '2025-11-06', species: { Alzavola: 2 } },
  { date: '2025-11-08', species: { Alzavola: 3, Moriglione: 1 } },
  { date: '2025-11-09', species: { Alzavola: 2 } },
  { date: '2025-11-10', species: { Codone: 1 } },
  { date: '2025-11-12', species: { Alzavola: 3, Codone: 2 } },
  { date: '2025-11-13', species: { Alzavola: 3 } },
  { date: '2025-11-15', species: { Alzavola: 4, Beccaccino: 1 } },
  { date: '2025-11-16', species: { Alzavola: 1 } },
  { date: '2025-11-17', species: { Mestolone: 1 } },
  { date: '2025-11-19', species: {} },
  { date: '2025-11-20', species: { Alzavola: 3, Fischione: 1, Canapiglia: 1 } },
  { date: '2025-11-22', species: {} },
  { date: '2025-11-23', species: {} },
  { date: '2025-11-24', species: { Alzavola: 3 } },
  { date: '2025-11-26', species: { Alzavola: 2, Beccaccino: 2 } },
  { date: '2025-11-27', species: { Alzavola: 2 } },
  { date: '2025-11-29', species: {} },
  { date: '2025-11-30', species: { Alzavola: 1 } },
  { date: '2025-12-01', species: { Mestolone: 1 } },
  { date: '2025-12-03', species: {} },
  { date: '2025-12-04', species: { 'Germano Reale': 1, Mestolone: 1 } },
  { date: '2025-12-06', species: { Alzavola: 2 } },
  { date: '2025-12-07', species: {} },
  { date: '2025-12-08', species: {} },
  { date: '2025-12-10', species: { Alzavola: 2, Fischione: 3 } },
  { date: '2025-12-11', species: { Alzavola: 1 } },
  { date: '2025-12-13', species: {} },
  { date: '2025-12-14', species: {} },
  { date: '2025-12-15', species: {} },
  { date: '2025-12-17', species: { Alzavola: 1 } },
  { date: '2025-12-18', species: { Fischione: 1 } },
  { date: '2025-12-20', species: { 'Germano Reale': 2, Fischione: 1 } },
  { date: '2025-12-21', species: { Codone: 1 } },
  { date: '2025-12-22', species: { Alzavola: 1 } },
  { date: '2025-12-24', species: { 'Germano Reale': 1, Mestolone: 1, Porciglione: 1 } },
  { date: '2025-12-25', species: {} },
  { date: '2025-12-27', species: {} },
  { date: '2025-12-28', species: {} },
  { date: '2025-12-29', species: { Fischione: 1 } },
  { date: '2025-12-31', species: {} },
  { date: '2026-01-01', species: {} },
  { date: '2026-01-03', species: {} },
  { date: '2026-01-04', species: { Alzavola: 1, Fischione: 3, Mestolone: 1 } },
  { date: '2026-01-05', species: { 'Germano Reale': 1, Alzavola: 3, Mestolone: 1 } },
  { date: '2026-01-07', species: { Canapiglia: 3, Mestolone: 4 } },
  { date: '2026-01-08', species: { Alzavola: 1, Canapiglia: 1 } },
  { date: '2026-01-10', species: { Alzavola: 4, Fischione: 1 } },
  { date: '2026-01-11', species: {} },
  { date: '2026-01-12', species: { Alzavola: 2, Codone: 2 } },
  { date: '2026-01-14', species: {} },
  { date: '2026-01-15', species: { Alzavola: 2, Fischione: 1, Canapiglia: 2 } },
  { date: '2026-01-17', species: { Alzavola: 2, Mestolone: 1, Moriglione: 1 } },
  { date: '2026-01-18', species: { Alzavola: 2 } },
  { date: '2026-01-19', species: { Alzavola: 3 } },
  { date: '2026-01-21', species: { Alzavola: 3 } },
  { date: '2026-01-22', species: {} },
  { date: '2026-01-24', species: { Alzavola: 6, Mestolone: 1 } },
  { date: '2026-01-25', species: { Alzavola: 1 } },
  { date: '2026-01-26', species: { Alzavola: 1, Mestolone: 2 } },
  { date: '2026-01-28', species: { 'Germano Reale': 4, Alzavola: 2, Mestolone: 4 } },
  { date: '2026-01-29', species: { Mestolone: 4 } },
  { date: '2026-01-31', species: { Mestolone: 3 } }
];

const slugifySpecies = (species: string): string =>
  species
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

export const SEASON_2025_2026_HARVESTS: Harvest[] = RAW_SEASON_2025_2026_DAYS.flatMap((day) =>
  Object.entries(day.species)
    .filter(([, count]) => count > 0)
    .map(([rawSpecies, count]) => {
      const species = canonicalizeSpecies(rawSpecies);
      return {
        id: `hist_2025_2026_${day.date}_${slugifySpecies(species)}`,
        date: day.date,
        species,
        count,
        hunterUid: '',
        hunterName: ''
      };
    })
);
