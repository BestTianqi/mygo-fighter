package services.edge.routes

import cats.data.Kleisli
import cats.effect.IO
import io.circe.Json
import org.http4s.{Header, HttpApp, Method, Request, Response, Status}
import org.http4s.circe.*
import org.http4s.dsl.io.*
import org.typelevel.ci.CIString
import services.system.routes.OriginCheck

/** Cross-origin access belongs only at the public edge. Room tokens still travel in JSON messages
  * and the first socket frame, never in cookies or URL parameters.
  */
private[edge] object ToyAccess:
  private def header(r: Request[IO], name: String): Option[String] =
    r.headers.get(CIString(name)).filter(_.tail.isEmpty).map(_.head.value)

  private def cors(response: Response[IO], origin: String): Response[IO] =
    response.putHeaders(
      Header.Raw(CIString("Access-Control-Allow-Origin"), origin),
      Header.Raw(CIString("Vary"), "Origin")
    )

  private def preflight(request: Request[IO], origin: String): IO[Response[IO]] =
    val requested = header(request, "Access-Control-Request-Headers").getOrElse("")
    if !header(request, "Access-Control-Request-Method").contains("POST") ||
      requested.split(",").exists(h => h.trim.nonEmpty && !h.trim.equalsIgnoreCase("content-type"))
    then Forbidden()
    else
      IO.pure(
        cors(Response[IO](Status.NoContent), origin).putHeaders(
          Header.Raw(CIString("Access-Control-Allow-Methods"), "POST"),
          Header.Raw(CIString("Access-Control-Allow-Headers"), "Content-Type"),
          Header.Raw(CIString("Access-Control-Max-Age"), "600")
        )
      )

  def wrap(origins: Set[String], app: HttpApp[IO]): HttpApp[IO] = Kleisli { request =>
    val path = request.uri.path.segments.map(_.decoded()).toList
    val api = path match
      case List("api", _) => request.method == Method.POST || request.method == Method.OPTIONS
      case _              => false
    val socket = request.method == Method.GET && path == List("ws")
    if (!api && !socket) || OriginCheck.sameOrigin(request) then app(request)
    else
      header(request, "Origin").filter(origins.contains) match
        case None              => Forbidden(Json.obj("error" -> Json.fromString("请从联机服务页面进入")))
        case Some(_) if socket => app(request)
        case Some(origin) if request.method == Method.OPTIONS => preflight(request, origin)
        case Some(origin)                                     =>
          if header(request, "Content-Type").exists(
              _.takeWhile(_ != ';').trim.equalsIgnoreCase("application/json")
            )
          then app(request).map(cors(_, origin))
          else UnsupportedMediaType()
  }
