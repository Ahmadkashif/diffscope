import { Lens } from '../types.js';
import { necessityLens } from './necessity.js';
import { fragilityLens } from './fragility.js';
import { modularityLens } from './modularity.js';

export const allLenses: Lens[] = [necessityLens, fragilityLens, modularityLens];
