import {
  Body,
  Controller,
  Get,
  type INestApplication,
  Post,
  UsePipes,
} from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { z } from "zod";

import { ConflictError } from "../../domain/app-error";
import { CorrelationIdMiddleware } from "../http/correlation-id.middleware";
import { GlobalExceptionFilter } from "../http/global-exception.filter";
import { ResponseEnvelopeInterceptor } from "../http/response-envelope.interceptor";
import { ZodValidationPipe } from "../http/zod-validation.pipe";
import { paginated } from "../http/response-envelope";
import { CORRELATION_ID_HEADER, isUuid } from "../http/correlation-id";

const createSchema = z.object({ districtCode: z.string().min(1) });

@Controller()
class ProbeController {
  @Get("ok")
  ok(): { hello: string } {
    return { hello: "world" };
  }

  @Get("list")
  list(): ReturnType<typeof paginated> {
    return paginated([{ id: 1 }, { id: 2 }], { page: 1, pageSize: 20, total: 2 });
  }

  @Get("boom")
  boom(): never {
    throw new ConflictError("duplicate vote");
  }

  @Post("validate")
  @UsePipes(new ZodValidationPipe(createSchema))
  validate(@Body() body: { districtCode: string }): { districtCode: string } {
    return body;
  }
}

describe("HTTP foundation (envelope + error mapping) via Supertest", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProbeController],
    }).compile();

    app = moduleRef.createNestApplication();
    const correlation = new CorrelationIdMiddleware();
    app.use((req: never, res: never, next: () => void) =>
      correlation.use(req, res, next),
    );
    app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("wraps a success response in { data, meta }", async () => {
    const res = await request(app.getHttpServer()).get("/ok").expect(200);
    expect(res.body.data).toEqual({ hello: "world" });
    expect(isUuid(res.body.meta.requestId)).toBe(true);
    expect(typeof res.body.meta.timestamp).toBe("string");
  });

  it("echoes the correlation id header and reuses an incoming UUID", async () => {
    const incoming = "44444444-4444-4444-8444-444444444444";
    const res = await request(app.getHttpServer())
      .get("/ok")
      .set(CORRELATION_ID_HEADER, incoming)
      .expect(200);
    expect(res.headers[CORRELATION_ID_HEADER]).toBe(incoming);
    expect(res.body.meta.requestId).toBe(incoming);
  });

  it("passes pagination meta through for list responses", async () => {
    const res = await request(app.getHttpServer()).get("/list").expect(200);
    expect(res.body.data).toEqual([{ id: 1 }, { id: 2 }]);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 20, total: 2 });
  });

  it("maps a thrown AppError to the error envelope", async () => {
    const res = await request(app.getHttpServer()).get("/boom").expect(409);
    expect(res.body).toEqual({
      error: {
        code: "CONFLICT",
        message: "duplicate vote",
        requestId: expect.any(String),
      },
    });
    expect(isUuid(res.body.error.requestId)).toBe(true);
  });

  it("maps a zod validation failure to 400 VALIDATION_ERROR with details", async () => {
    const res = await request(app.getHttpServer())
      .post("/validate")
      .send({ districtCode: "" })
      .expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details).toEqual([
      { field: "districtCode", issue: expect.any(String) },
    ]);
  });

  it("returns a valid body unchanged through the pipe", async () => {
    const res = await request(app.getHttpServer())
      .post("/validate")
      .send({ districtCode: "BKK-01" })
      .expect(201);
    expect(res.body.data).toEqual({ districtCode: "BKK-01" });
  });
});
