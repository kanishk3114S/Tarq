# Contracts

JSON Schemas shared by Node and Python. The only thing the services share.

- `schemas/`: requests, jobs, live events, model output, errors, and the files in `config/`.
- `fixtures/`: valid and invalid examples. `npm run contracts` sends every one through Ajv in Node and through jsonschema in Python, and both must agree.

To change one: edit the schema, add an example that is accepted and one that is refused, update both sides, run `npm run contracts`. Unknown fields are refused, so deploy the side that reads a new field first.
