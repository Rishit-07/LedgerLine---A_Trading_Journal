export default {
  functions: {
    streakmaintenance: {
      name: 'Journal streak maintenance',
      source: './backend/functions/streak-maintenance.js',
    },
  },
  triggers: {
    'streak-maintenance': {
      type: 'schedule',
      function: 'streakmaintenance',
      cron: '*/5 * * * *',
    },
  },
};
