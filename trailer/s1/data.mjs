// Ranking and pairings from the website's own data file, so the film can never disagree with the site.
import { S1_GAMES_PER_ROUND, S1_QUARTERFINALS, S1_STANDINGS } from '../../src/landing/tournamentData.ts';
export default {
  games: S1_GAMES_PER_ROUND * 2,
  standings: S1_STANDINGS.map(({ id, shortName, family, r1Wins, r2Wins }) => ({ id, shortName, family, wins: r1Wins + r2Wins })),
  quarterfinals: S1_QUARTERFINALS,
};
