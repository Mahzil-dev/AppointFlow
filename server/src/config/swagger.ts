import swaggerJsdoc from 'swagger-jsdoc';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'AppointFlow Booking & Appointment System API',
      version: '1.0.0',
      description:
        'Full-stack multi-role booking platform API with timezone-aware slot generation, concurrency-safe double-booking prevention, temporary holds, state machine lifecycle, and background notifications.',
    },
    servers: [{ url: '/api', description: 'API Base Path' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [{ bearerAuth: [] }],
  },
  apis: ['./src/routes/*.ts'],
};

export const swaggerSpec = swaggerJsdoc(options);
