import { GeneratorSection } from "@/components/generator/generator-section";
import { ExamplePreview } from "@/components/marketing/example-preview";
import { CliSection, EngineSection, HowItWorks, SiteFooter } from "@/components/marketing/sections";
import { SiteHeader } from "@/components/site-header";

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main>
        <div className="mx-auto max-w-6xl px-5 pt-14 pb-20 sm:px-8 sm:pt-20">
          <div className="mb-10 max-w-3xl">
            <h1 className="font-display text-[44px] leading-[0.98] font-semibold tracking-[-0.025em] text-ink sm:text-[64px] lg:text-[76px]">
              Your API docs. Your collections. Instantly.
            </h1>
            <p className="mt-5 max-w-[56ch] text-[17px] leading-relaxed text-graphite">
              Turn any Swagger or OpenAPI specification into complete Bruno and Postman collections. No manual setup. No missing endpoints.
            </p>
          </div>
          <GeneratorSection />
        </div>

        <div className="border-t border-rule bg-surface/40">
          <div className="mx-auto max-w-6xl space-y-24 px-5 py-20 sm:px-8">
            <ExamplePreview />
            <HowItWorks />
            <CliSection />
            <EngineSection />
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
