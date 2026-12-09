import { Harvest, canonicalizeSpecies } from '../types';

type RawSpeciesCounts = Record<string, number>;

interface DailySeasonArchiveEntry {
  date: string;
  species: RawSpeciesCounts;
}

/**
 * Verified complete harvest log for the 2023-2024 hunting season (2023-09-17 to 2024-01-31).
 * Sourced directly from the official club season spreadsheet.
 * Note: Hunter names were intentionally omitted as requested.
 * Totals: 157 Anatidi + 72 Altre Specie = 229 total specimens across 98 hunting days.
 */
const RAW_SEASON_2023_2024_DAYS: DailySeasonArchiveEntry[] = [
  { date: '2023-09-17', species: { Alzavola: 22, Mestolone: 8, Marzaiola: 6, Beccaccino: 10, Colombaccio: 3, Fagiano: 1 } },
  { date: '2023-09-18', species: { Alzavola: 2, Beccaccino: 1 } },
  { date: '2023-09-20', species: {} },
  { date: '2023-09-21', species: { Alzavola: 1, Beccaccino: 1, "Gallinella d'acqua": 1 } },
  { date: '2023-09-23', species: { Alzavola: 3 } },
  { date: '2023-09-24', species: { Alzavola: 1 } },
  { date: '2023-09-25', species: { Alzavola: 2 } },
  { date: '2023-09-27', species: { 'Germano Reale': 2, Alzavola: 2, Fischione: 1 } },
  { date: '2023-09-28', species: { Alzavola: 8, Mestolone: 1 } },
  { date: '2023-09-30', species: { Colombaccio: 1 } },
  { date: '2023-10-01', species: { Alzavola: 3 } },
  { date: '2023-10-02', species: { Alzavola: 1 } },
  { date: '2023-10-04', species: {} },
  { date: '2023-10-05', species: { 'Germano Reale': 1, Colombaccio: 1, Fagiano: 1 } },
  { date: '2023-10-07', species: { Alzavola: 1, Colombaccio: 1 } },
  { date: '2023-10-08', species: { Alzavola: 2, Colombaccio: 1, Porciglione: 2 } },
  { date: '2023-10-09', species: {} },
  { date: '2023-10-11', species: { Alzavola: 3, Codone: 1, Beccaccino: 2, Colombaccio: 1, Fagiano: 1, "Gallinella d'acqua": 1 } },
  { date: '2023-10-12', species: {} },
  { date: '2023-10-14', species: { Alzavola: 2, Beccaccino: 5, Colombaccio: 2 } },
  { date: '2023-10-15', species: { Alzavola: 1 } },
  { date: '2023-10-16', species: {} },
  { date: '2023-10-18', species: {} },
  { date: '2023-10-19', species: { Codone: 3, Mestolone: 1, Beccaccino: 2 } },
  { date: '2023-10-21', species: { Alzavola: 1, Mestolone: 1, Beccaccino: 4, Frullino: 1, Colombaccio: 1 } },
  { date: '2023-10-22', species: { Alzavola: 2 } },
  { date: '2023-10-23', species: { Mestolone: 1 } },
  { date: '2023-10-25', species: { Alzavola: 12, Beccaccino: 2 } },
  { date: '2023-10-26', species: { 'Germano Reale': 2, Alzavola: 1 } },
  { date: '2023-10-28', species: { Frullino: 1, Colombaccio: 1 } },
  { date: '2023-10-29', species: {} },
  { date: '2023-10-30', species: { Codone: 1 } },
  { date: '2023-11-01', species: {} },
  { date: '2023-11-02', species: { Fischione: 3, Codone: 1, Mestolone: 1 } },
  { date: '2023-11-04', species: { Codone: 1, Beccaccino: 1 } },
  { date: '2023-11-05', species: { Mestolone: 1 } },
  { date: '2023-11-06', species: {} },
  { date: '2023-11-08', species: { 'Germano Reale': 1, Alzavola: 2, Folaga: 1, Frullino: 1 } },
  { date: '2023-11-09', species: {} },
  { date: '2023-11-11', species: {} },
  { date: '2023-11-12', species: {} },
  { date: '2023-11-13', species: {} },
  { date: '2023-11-15', species: { Alzavola: 3, Porciglione: 1 } },
  { date: '2023-11-16', species: { Mestolone: 1 } },
  { date: '2023-11-18', species: { 'Germano Reale': 1, "Gallinella d'acqua": 1, Porciglione: 1 } },
  { date: '2023-11-19', species: { 'Germano Reale': 1, Alzavola: 2 } },
  { date: '2023-11-20', species: {} },
  { date: '2023-11-22', species: { Alzavola: 1 } },
  { date: '2023-11-23', species: { Alzavola: 4 } },
  { date: '2023-11-25', species: { Beccaccino: 1 } },
  { date: '2023-11-26', species: { 'Germano Reale': 1, Beccaccino: 1 } },
  { date: '2023-11-27', species: {} },
  { date: '2023-11-29', species: {} },
  { date: '2023-11-30', species: {} },
  { date: '2023-12-02', species: {} },
  { date: '2023-12-03', species: {} },
  { date: '2023-12-04', species: {} },
  { date: '2023-12-06', species: {} },
  { date: '2023-12-07', species: {} },
  { date: '2023-12-09', species: { Alzavola: 3 } },
  { date: '2023-12-10', species: {} },
  { date: '2023-12-11', species: {} },
  { date: '2023-12-13', species: { Alzavola: 1, "Gallinella d'acqua": 3 } },
  { date: '2023-12-14', species: {} },
  { date: '2023-12-16', species: { Alzavola: 2, Frullino: 2, "Gallinella d'acqua": 1 } },
  { date: '2023-12-17', species: { Beccaccino: 2 } },
  { date: '2023-12-18', species: { Alzavola: 2, Beccaccino: 1, Frullino: 1, Porciglione: 1 } },
  { date: '2023-12-20', species: {} },
  { date: '2023-12-21', species: {} },
  { date: '2023-12-23', species: {} },
  { date: '2023-12-24', species: {} },
  { date: '2023-12-25', species: {} },
  { date: '2023-12-27', species: { Porciglione: 1 } },
  { date: '2023-12-28', species: { Canapiglia: 3 } },
  { date: '2023-12-30', species: { Beccaccino: 1 } },
  { date: '2023-12-31', species: {} },
  { date: '2024-01-01', species: {} },
  { date: '2024-01-03', species: {} },
  { date: '2024-01-04', species: { Alzavola: 1 } },
  { date: '2024-01-06', species: { Alzavola: 2 } },
  { date: '2024-01-07', species: { "Gallinella d'acqua": 1 } },
  { date: '2024-01-08', species: {} },
  { date: '2024-01-10', species: {} },
  { date: '2024-01-11', species: {} },
  { date: '2024-01-13', species: { Fischione: 1 } },
  { date: '2024-01-14', species: {} },
  { date: '2024-01-15', species: {} },
  { date: '2024-01-17', species: { Alzavola: 4 } },
  { date: '2024-01-18', species: {} },
  { date: '2024-01-20', species: {} },
  { date: '2024-01-21', species: { Alzavola: 1 } },
  { date: '2024-01-22', species: {} },
  { date: '2024-01-24', species: {} },
  { date: '2024-01-25', species: {} },
  { date: '2024-01-27', species: { Alzavola: 1, Mestolone: 2 } },
  { date: '2024-01-28', species: {} },
  { date: '2024-01-29', species: {} },
  { date: '2024-01-31', species: { Alzavola: 11, "Gallinella d'acqua": 1, Porciglione: 1 } }
];

const slugifySpecies = (species: string): string =>
  species
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

export const SEASON_2023_2024_HARVESTS: Harvest[] = RAW_SEASON_2023_2024_DAYS.flatMap((day) =>
  Object.entries(day.species)
    .filter(([, count]) => count > 0)
    .map(([rawSpecies, count]) => {
      const species = canonicalizeSpecies(rawSpecies);
      return {
        id: `hist_2023_2024_${day.date}_${slugifySpecies(species)}`,
        date: day.date,
        species,
        count,
        hunterUid: '',
        hunterName: ''
      };
    })
);
