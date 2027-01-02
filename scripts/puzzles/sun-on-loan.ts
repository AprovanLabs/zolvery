// Generates gardens for Sun on Loan.
import { fill } from './bank';
import { make, same } from './sun-on-loan/generate';

// Lets the server make more gardens on demand.
export const supply = {};

await fill('sun-on-loan', { maker: make, same });
