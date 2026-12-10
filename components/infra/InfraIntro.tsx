export function InfraIntro() {
  return (
    <p className="lab-intro infra-intro" data-scramble>
      The pattern behind my internship backend: FastAPI on EC2 in an Auto
      Scaling group behind a load balancer, static assets on S3 and CloudFront,
      rolling releases. Push traffic, crash a server, ship a new version. This
      is a teaching simulation, so the numbers are illustrative, not production
      metrics.
    </p>
  );
}
