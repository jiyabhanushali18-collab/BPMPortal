// src/utils/address.js — An address: what is asked, what is wrong with it, and how it is shown

export const EMPTY_ADDRESS = { house: '', street: '', area: '', landmark: '', city: '', state: '', pincode: '' };

export const addressComplete = (a) => Object.values({ ...EMPTY_ADDRESS, ...a }).every((v) => String(v).trim() !== '');

/** What is wrong with the address, by field, in plain words. An empty object means it is fine. */
export function addressProblems(a) {
  const found = {};
  if (!a.house.trim()) found.house = 'Please enter the house or flat number.';
  if (!a.street.trim()) found.street = 'Please enter the street.';
  if (!a.area.trim()) found.area = 'Please enter the area.';
  if (!a.landmark.trim()) found.landmark = 'Please enter a landmark, for example “Near the temple”.';
  if (!a.city.trim()) found.city = 'Please enter the city or village.';
  if (!a.state) found.state = 'Please choose the state.';
  if (!/^\d{6}$/.test(a.pincode)) found.pincode = 'Please enter the 6-digit PIN code.';
  return found;
}

/** A saved address (House, Street…) as the form's fields (house, street…) */
export const addressFromSaved = (a) => ({
  house: a?.House || '', street: a?.Street || '', area: a?.Area || '', landmark: a?.Landmark || '',
  city: a?.City || '', state: a?.State || '', pincode: a?.Pincode || '',
});

/** One line to read, from either shape. Parts that are missing (older addresses have no city or state) are left out. */
export function addressLine(a) {
  if (!a) return '';
  const f = 'House' in a || 'Street' in a ? addressFromSaved(a) : { ...EMPTY_ADDRESS, ...a };
  return [f.house, f.street, f.area, f.landmark, f.city, f.state, f.pincode && `PIN ${f.pincode}`].filter((v) => v && String(v).trim()).join(', ');
}
