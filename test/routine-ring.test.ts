import { allCounts, testRoutines } from './routines';

testRoutines([{}, { mode: 'passing' }, ...allCounts('ring')]);
