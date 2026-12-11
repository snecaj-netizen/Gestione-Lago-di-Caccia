import { Harvest, canonicalizeSpecies } from '../types';

type RawSpeciesCounts = Record<string, number>;

interface DailySeasonArchiveEntry {
  date: string;
  species: RawSpeciesCounts;
}

/**
 * Verified complete harvest log for the 2016-2017 hunting season (2016-09-18 to 2017-01-30).
 * Sourced directly from the official club season spreadsheet.
 * Note: Hunter names were intentionally omitted.
 * Totals: 420 Anatidi + 80 Altre Specie = 500 total specimens across 77 hunting days.
 */
const RAW_SEASON_2016_2017_DAYS: DailySeasonArchiveEntry[] = [
  { date: '2016-09-18', species: { Alzavola: 40, 'Germano Reale': 3, Mestolone: 3, Moriglione: 2 } },
  { date: '2016-09-19', species: { Alzavola: 17, 'Germano Reale': 2, Mestolone: 1 } },
  { date: '2016-09-21', species: { Alzavola: 7, Mestolone: 1 } },
  { date: '2016-09-24', species: { Alzavola: 2, Folaga: 1, Beccaccino: 2 } },
  { date: '2016-09-25', species: { Alzavola: 8, Codone: 1, Beccaccino: 2 } },
  { date: '2016-09-26', species: { Alzavola: 8, Beccaccino: 1 } },
  { date: '2016-10-01', species: { Alzavola: 1, 'Germano Reale': 1, Codone: 1, Folaga: 1, Beccaccino: 2 } },
  { date: '2016-10-02', species: { Beccaccino: 2 } },
  { date: '2016-10-05', species: { Alzavola: 11, Beccaccino: 1 } },
  { date: '2016-10-06', species: { Alzavola: 1, 'Germano Reale': 1, Codone: 4, Beccaccino: 1 } },
  { date: '2016-10-08', species: { Alzavola: 3, 'Germano Reale': 1, Beccaccino: 1, Frullino: 1 } },
  { date: '2016-10-09', species: { Alzavola: 2, Codone: 1 } },
  { date: '2016-10-10', species: { Alzavola: 6, Beccaccino: 2 } },
  { date: '2016-10-12', species: { Alzavola: 2 } },
  { date: '2016-10-13', species: { Alzavola: 14, 'Germano Reale': 1, Codone: 1, Beccaccino: 3 } },
  { date: '2016-10-15', species: { Codone: 1 } },
  { date: '2016-10-20', species: { Alzavola: 13, 'Germano Reale': 1, Codone: 1 } },
  { date: '2016-10-23', species: { Alzavola: 1 } },
  { date: '2016-10-26', species: { Alzavola: 1 } },
  { date: '2016-10-27', species: { Alzavola: 1, Beccaccino: 2 } },
  { date: '2016-10-29', species: { Alzavola: 3 } },
  { date: '2016-11-02', species: { Alzavola: 1, Beccaccino: 2, Fischione: 1 } },
  { date: '2016-11-03', species: { Alzavola: 2 } },
  { date: '2016-11-05', species: { Alzavola: 15 } },
  { date: '2016-11-06', species: { Alzavola: 20, Beccaccino: 2 } },
  { date: '2016-11-07', species: { Alzavola: 24, Beccaccino: 1, Frullino: 2, Pavoncella: 2, Tordo: 1, Lepre: 1 } },
  { date: '2016-11-09', species: { Alzavola: 1 } },
  { date: '2016-11-10', species: { Alzavola: 4 } },
  { date: '2016-11-12', species: { Alzavola: 1, Frullino: 1, Fischione: 2 } },
  { date: '2016-11-13', species: { Fischione: 1 } },
  { date: '2016-11-14', species: { 'Germano Reale': 3, Pavoncella: 3 } },
  { date: '2016-11-16', species: { Alzavola: 2, Canapiglia: 1 } },
  { date: '2016-11-17', species: { Alzavola: 1, Fischione: 1 } },
  { date: '2016-11-19', species: {} },
  { date: '2016-11-20', species: { Alzavola: 1 } },
  { date: '2016-11-21', species: { Alzavola: 1 } },
  { date: '2016-11-24', species: { Alzavola: 9, Beccaccino: 1, Pavoncella: 1 } },
  { date: '2016-11-26', species: { Alzavola: 2, Folaga: 1 } },
  { date: '2016-11-27', species: { 'Germano Reale': 1, Codone: 1 } },
  { date: '2016-11-30', species: { Alzavola: 15, 'Germano Reale': 1, Mestolone: 1, Pavoncella: 4 } },
  { date: '2016-12-01', species: { Alzavola: 1, Beccaccino: 2, Pavoncella: 1 } },
  { date: '2016-12-03', species: { Alzavola: 2, Fischione: 1 } },
  { date: '2016-12-04', species: { Alzavola: 2 } },
  { date: '2016-12-05', species: { Alzavola: 2, Pavoncella: 1, Lepre: 1 } },
  { date: '2016-12-07', species: { Alzavola: 1, Beccaccino: 1, Pavoncella: 2 } },
  { date: '2016-12-08', species: { Alzavola: 4, 'Germano Reale': 1, Pavoncella: 2 } },
  { date: '2016-12-10', species: { Alzavola: 4, Frullino: 1 } },
  { date: '2016-12-11', species: { Alzavola: 2, Beccaccino: 1 } },
  { date: '2016-12-12', species: { Alzavola: 15, 'Germano Reale': 2, Frullino: 1 } },
  { date: '2016-12-14', species: { Alzavola: 1, Beccaccino: 1 } },
  { date: '2016-12-15', species: { Alzavola: 2, Pavoncella: 2 } },
  { date: '2016-12-17', species: { Alzavola: 2 } },
  { date: '2016-12-18', species: { Alzavola: 1, Beccaccino: 1 } },
  { date: '2016-12-19', species: { Alzavola: 1, 'Germano Reale': 1 } },
  { date: '2016-12-21', species: { Alzavola: 2, Pavoncella: 2 } },
  { date: '2016-12-22', species: { Frullino: 2 } },
  { date: '2016-12-26', species: { Alzavola: 1, Beccaccino: 1, "Gallinella d'acqua": 2 } },
  { date: '2016-12-28', species: { Alzavola: 4, Frullino: 1 } },
  { date: '2016-12-31', species: { Alzavola: 5 } },
  { date: '2017-01-01', species: { Alzavola: 1 } },
  { date: '2017-01-02', species: { Alzavola: 8, Folaga: 1, Beccaccino: 1, Frullino: 1 } },
  { date: '2017-01-05', species: { Alzavola: 11, 'Germano Reale': 1 } },
  { date: '2017-01-07', species: { Alzavola: 5, Beccaccino: 2, Frullino: 1, Fischione: 4, Pavoncella: 2 } },
  { date: '2017-01-08', species: { Alzavola: 3, Codone: 1, Beccaccino: 1, Fischione: 2 } },
  { date: '2017-01-09', species: { Alzavola: 3 } },
  { date: '2017-01-12', species: { Alzavola: 5, 'Germano Reale': 1 } },
  { date: '2017-01-14', species: { Alzavola: 4 } },
  { date: '2017-01-15', species: { 'Germano Reale': 1 } },
  { date: '2017-01-16', species: { Alzavola: 13, 'Germano Reale': 2 } },
  { date: '2017-01-18', species: { Alzavola: 1 } },
  { date: '2017-01-21', species: { Alzavola: 1 } },
  { date: '2017-01-22', species: {} },
  { date: '2017-01-23', species: { Canapiglia: 1 } },
  { date: '2017-01-25', species: { Alzavola: 13, Mestolone: 1, Beccaccino: 2 } },
  { date: '2017-01-28', species: {} },
  { date: '2017-01-29', species: {} },
  { date: '2017-01-30', species: { 'Germano Reale': 1 } }
];

const slugifySpecies = (species: string): string =>
  species
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

export const SEASON_2016_2017_HARVESTS: Harvest[] = RAW_SEASON_2016_2017_DAYS.flatMap((day) =>
  Object.entries(day.species)
    .filter(([, count]) => count > 0)
    .map(([rawSpecies, count]) => {
      const species = canonicalizeSpecies(rawSpecies);
      return {
        id: `hist_2016_2017_${day.date}_${slugifySpecies(species)}`,
        date: day.date,
        species,
        count,
        hunterUid: '',
        hunterName: ''
      };
    })
);
