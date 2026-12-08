---
layout: home
# The title already names the site; no "| Trackalizer" suffix.
titleTemplate: false
title: Trackalizer – User guide
hero:
  name: Trackalizer
  text: User guide
  tagline: Nutrition, body and activity, calendar, household, vehicles and finances in one place, on your own server.
  actions:
    - theme: brand
      text: Installation
      link: /en/start/installation
    - theme: alt
      text: First steps
      link: /en/start/first-steps
features:
  - title: Nutrition
    details: Diary with barcodes and Open Food Facts, your own foods, recipes and dishes, daily goals from your data, AI estimates.
    link: /en/areas/nutrition
  - title: Body and activity
    details: Weighings (also from the scale app's result image), steps and active calories from Health Connect, Polar trainings, energy balance.
    link: /en/areas/body-activity
  - title: Contacts and calendar
    details: Events with repetitions, birthdays, public holidays, ICS subscriptions, waste collection and reminders in the app.
    link: /en/areas/calendar
  - title: Household
    details: Open items with other people, shopping list, receipts, prices, stock and the inventory with warranty and maintenance.
    link: /en/areas/shopping
  - title: Vehicles
    details: Odometer readings, fuel and costs, reminders and the logbook for the tax office.
    link: /en/areas/vehicles
  - title: Finances and depots
    details: Accounts with CSV import, categories and rules, budgets, depots with prices and taxes, net worth.
    link: /en/areas/finances
---

## What is Trackalizer?

Trackalizer is a personal tracker you run yourself: one Docker container with one SQLite file.
Your data stays on your server. You use it in the browser and in the Android app. Every account
sees only its own data, but one instance can have several people, for example a household.

The name says what it does: **Track**ing, recording everything with little effort, and
**Analyz**ing, seeing how the areas relate, for example food and weight, or food costs from your
receipts.

## How this guide is organised

- **Getting started:** installing with Docker, the first account and basic settings, the Android app.
- **Areas:** one chapter per area, as it appears in the navigation.
- **Operation:** users, backups, updates and the log, AI clients through MCP.

Terms in **bold** with arrows, such as **Profile → Security**, are paths through the interface.
You open the profile menu with your picture or initials at the top right.
