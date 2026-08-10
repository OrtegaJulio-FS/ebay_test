#!/usr/bin/env node
/** Prints a 64-character verification token using only [A-Za-z0-9_-]. */
import crypto from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const bytes = crypto.randomBytes(64);

console.log(Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join(''));
