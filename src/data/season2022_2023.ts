import { Harvest, canonicalizeSpecies } from '../types';

type RawSpeciesCounts = Record<string, number>;

interface DailySeasonArchiveEntry {
  date: string;
  species: RawSpeciesCounts;
}

/**
 * Verified complete harvest log for the 2022-2023 hunting season (2022-09-18 to 2023-01-30).
 * Sourced directly from the official club season spreadsheet.
 * Note: Hunter names were intentionally omitted as requested.
 * Totals: 188 Anatidi + 49 Altre Specie = 237 total specimens across 97 hunting days.
 */
const RAW_SEASON_2022_2023_DAYS: DailySeasonArchiveEntry[] = [
  { date: '2022-09-18', species: { 'Germano Reale': 6, Mestolone: 3, Beccaccino: 2, Colombaccio: 2 } },
  { date: '2022-09-19', species: { 'Germano Reale': 4, Alzavola: 2, Beccaccino: 5, Colombaccio: 1 } },
  { date: '2022-09-21', species: {} },
  { date: '2022-09-22', species: { 'Germano Reale': 1, Alzavola: 1, Colombaccio: 1, Fagiano: 2 } },
  { date: '2022-09-24', species: { 'Germano Reale': 15, Alzavola: 8 } },
  { date: '2022-09-25', species: { Alzavola: 1, Mestolone: 1 } },
  { date: '2022-09-26', species: {} },
  { date: '2022-09-28', species: { 'Germano Reale': 2, Alzavola: 1, Mestolone: 1 } },
  { date: '2022-09-29', species: { Alzavola: 2, Lepre: 2, Porciglione: 2 } },
  { date: '2022-10-01', species: { Codone: 1 } },
  { date: '2022-10-02', species: {} },
  { date: '2022-10-03', species: { Lepre: 1 } },
  { date: '2022-10-05', species: { Alzavola: 3, Lepre: 1 } },
  { date: '2022-10-06', species: { Alzavola: 1 } },
  { date: '2022-10-08', species: { Alzavola: 4, Porciglione: 1 } },
  { date: '2022-10-09', species: {} },
  { date: '2022-10-10', species: {} },
  { date: '2022-10-12', species: { Alzavola: 5, Marzaiola: 1 } },
  { date: '2022-10-13', species: { 'Germano Reale': 1, Alzavola: 8, Folaga: 1 } },
  { date: '2022-10-15', species: { 'Germano Reale': 1, Alzavola: 1, Beccaccino: 1 } },
  { date: '2022-10-16', species: {} },
  { date: '2022-10-17', species: {} },
  { date: '2022-10-19', species: {} },
  { date: '2022-10-20', species: { Alzavola: 1, "Gallinella d'acqua": 1 } },
  { date: '2022-10-22', species: { Alzavola: 4, Fischione: 1, Codone: 1 } },
  { date: '2022-10-23', species: { Alzavola: 1, Codone: 1 } },
  { date: '2022-10-24', species: {} },
  { date: '2022-10-26', species: { Alzavola: 1 } },
  { date: '2022-10-27', species: { Beccaccino: 1 } },
  { date: '2022-10-29', species: { Alzavola: 1 } },
  { date: '2022-10-30', species: { Codone: 1, Beccaccino: 1 } },
  { date: '2022-10-31', species: {} },
  { date: '2022-11-02', species: { Alzavola: 1 } },
  { date: '2022-11-03', species: { Alzavola: 1, Codone: 1, Mestolone: 1 } },
  { date: '2022-11-05', species: { Alzavola: 6, Fischione: 1 } },
  { date: '2022-11-06', species: { Alzavola: 1, Mestolone: 1 } },
  { date: '2022-11-07', species: {} },
  { date: '2022-11-09', species: { Alzavola: 3, Beccaccino: 7 } },
  { date: '2022-11-10', species: { 'Germano Reale': 2 } },
  { date: '2022-11-12', species: { Alzavola: 1, Frullino: 1 } },
  { date: '2022-11-13', species: { Mestolone: 1 } },
  { date: '2022-11-14', species: {} },
  { date: '2022-11-16', species: { 'Germano Reale': 1, Alzavola: 5, Canapiglia: 3 } },
  { date: '2022-11-17', species: {} },
  { date: '2022-11-19', species: { Alzavola: 12, Fischione: 1, Mestolone: 2 } },
  { date: '2022-11-20', species: {} },
  { date: '2022-11-21', species: {} },
  { date: '2022-11-23', species: { Alzavola: 1, Canapiglia: 1 } },
  { date: '2022-11-24', species: {} },
  { date: '2022-11-26', species: { Codone: 1, Mestolone: 1 } },
  { date: '2022-11-27', species: { Mestolone: 1, Folaga: 1 } },
  { date: '2022-11-28', species: { Alzavola: 1 } },
  { date: '2022-11-30', species: {} },
  { date: '2022-12-01', species: {} },
  { date: '2022-12-03', species: { Alzavola: 9, Mestolone: 5 } },
  { date: '2022-12-04', species: { Alzavola: 1 } },
  { date: '2022-12-05', species: { Alzavola: 1, Mestolone: 1 } },
  { date: '2022-12-07', species: {} },
  { date: '2022-12-08', species: {} },
  { date: '2022-12-10', species: { Mestolone: 2 } },
  { date: '2022-12-11', species: { Mestolone: 1 } },
  { date: '2022-12-12', species: { 'Germano Reale': 1 } },
  { date: '2022-12-14', species: { Alzavola: 5, Mestolone: 3, "Gallinella d'acqua": 1 } },
  { date: '2022-12-15', species: {} },
  { date: '2022-12-17', species: { Mestolone: 1 } },
  { date: '2022-12-18', species: {} },
  { date: '2022-12-19', species: {} },
  { date: '2022-12-21', species: { Beccaccino: 1 } },
  { date: '2022-12-22', species: {} },
  { date: '2022-12-24', species: {} },
  { date: '2022-12-25', species: {} },
  { date: '2022-12-26', species: {} },
  { date: '2022-12-28', species: { 'Germano Reale': 1, Mestolone: 1 } },
  { date: '2022-12-29', species: {} },
  { date: '2022-12-31', species: {} },
  { date: '2023-01-01', species: {} },
  { date: '2023-01-02', species: {} },
  { date: '2023-01-04', species: {} },
  { date: '2023-01-05', species: {} },
  { date: '2023-01-07', species: { Alzavola: 2 } },
  { date: '2023-01-08', species: { Canapiglia: 2 } },
  { date: '2023-01-09', species: { Alzavola: 1, Beccaccino: 3 } },
  { date: '2023-01-11', species: { 'Germano Reale': 1, Alzavola: 1, Folaga: 1, Beccaccino: 3, Frullino: 4, "Gallinella d'acqua": 1 } },
  { date: '2023-01-12', species: {} },
  { date: '2023-01-14', species: {} },
  { date: '2023-01-15', species: {} },
  { date: '2023-01-16', species: {} },
  { date: '2023-01-18', species: { Alzavola: 4 } },
  { date: '2023-01-19', species: { Fischione: 1 } },
  { date: '2023-01-21', species: {} },
  { date: '2023-01-22', species: { Beccaccino: 1 } },
  { date: '2023-01-23', species: {} },
  { date: '2023-01-25', species: {} },
  { date: '2023-01-26', species: { Alzavola: 1 } },
  { date: '2023-01-28', species: {} },
  { date: '2023-01-29', species: { Alzavola: 1 } },
  { date: '2023-01-30', species: { Alzavola: 3, Mestolone: 3 } }
];

const slugifySpecies = (species: string): string =>
  species
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

export const SEASON_2022_2023_HARVESTS: Harvest[] = RAW_SEASON_2022_2023_DAYS.flatMap((day) =>
  Object.entries(day.species)
    .filter(([, count]) => count > 0)
    .map(([rawSpecies, count]) => {
      const species = canonicalizeSpecies(rawSpecies);
      return {
        id: `hist_2022_2023_${day.date}_${slugifySpecies(species)}`,
        date: day.date,
        species,
        count,
        hunterUid: '',
        hunterName: ''
      };
    })
);
