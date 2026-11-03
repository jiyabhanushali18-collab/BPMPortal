// src/utils/education.js — The lists the member form chooses from (spec section 4.2).
// Keep these in step with the lists in backend/routes/family.js, which checks them again on the server.

export const EDUCATION_LEVELS = [
  'No schooling', 'Std 1 to 4', 'Std 5 to 7', 'Std 8', 'Std 9 to 10', 'Std 11 to 12',
  'Diploma or ITI', 'Graduation', 'Post-graduation', 'Doctorate',
];

export const OCCUPATIONS = ['Student', 'Salaried job', 'Business', 'Farming', 'Daily wage or labour', 'Homemaker', 'Retired', 'Not working'];

// Only these are asked for a yearly income, so the household total counts earners only
const EARNERS = ['Salaried job', 'Business', 'Farming', 'Daily wage or labour', 'Retired'];
export const isEarner = (occupation) => EARNERS.includes(occupation);

export const isStudentOccupation = (occupation) => occupation === 'Student';
