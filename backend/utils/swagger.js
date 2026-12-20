// No route annotations are defined. Serve the existing OpenAPI document directly.
module.exports = {
  openapi: '3.0.0',
  info: {
    title: 'Jomla.ma API',
    version: '1.0.0',
    description: 'API documentation for Jomla.ma'
  },
  servers: [
    { url: process.env.SWAGGER_SERVER || 'http://localhost:5000' }
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT'
      }
    }
  },
  paths: {},
  tags: []
}
