// Koppeling tussen de app en de rekenkern. De app rekent nooit zelf; alles loopt via calc-core.
import nl from '../../../../parameters/nl.json';
import groningen from '../../../../parameters/local/groningen.json';
import { ParameterLibrary, type LibraryData, type LocalRuleSet } from '../../../../packages/calc-core/src/params.ts';

export * from '../../../../packages/calc-core/src/index.ts';

export const library = new ParameterLibrary(nl as unknown as LibraryData, [groningen as unknown as LocalRuleSet]);
export const parameterRecords = (nl as unknown as LibraryData).parameters;
export const localRuleSets = [groningen as unknown as LocalRuleSet];
