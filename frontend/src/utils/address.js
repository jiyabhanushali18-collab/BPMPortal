// src/utils/address.js — The household's home address: what is asked, and what is wrong with it

export const EMPTY_ADDRESS = { house: '', street: '', area: '', landmark: '', pincode: '' };

export const addressComplete = (a) => Object.values({ ...EMPTY_ADDRESS, ...a }).every((v) => String(v).trim() !== '');

/** What is wrong with the address, by field, in plain words. An empty object means it is fine. */
export function addressProblems(a) {
  const found = {};
  if (!a.house.trim()) found.house = 'Please enter the house or flat number.';
  if (!a.street.trim()) found.street = 'Please enter the street.';
  if (!a.area.trim()) found.area = 'Please enter the area.';
  if (!a.landmark.trim()) found.landmark = 'Please enter a landmark, for example “Near the temple”.';
  if (!/^\d{6}$/.test(a.pincode)) found.pincode = 'Please enter the 6-digit PIN code.';
  return found;
}
