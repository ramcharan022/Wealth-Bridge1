require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { Bank, User, LoanProduct, InvestmentScheme, InsurancePlan, Application, Notification, Review } = require('./models');

const seedData = async () => {
  try {
    // Connect to database
    try {
      const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/finwise';
      await mongoose.connect(mongoUri, {
        serverSelectionTimeoutMS: 5000
      });
      console.log('MongoDB Connected for Seeding...');
      process.env.MOCK_DB = 'false';
    } catch (err) {
      console.warn('⚠️  MongoDB Connection failed during seeding. Falling back to seeding Mock JSON Database files...');
      process.env.MOCK_DB = 'true';
    }

    // Clear existing data
    await Bank.deleteMany();
    await User.deleteMany();
    await LoanProduct.deleteMany();
    await InvestmentScheme.deleteMany();
    await InsurancePlan.deleteMany();
    await Application.deleteMany();
    await Notification.deleteMany();
    await Review.deleteMany();
    console.log('Existing data cleared.');

    // 1. Seed Users
    const salt = await bcrypt.genSalt(10);
    const hashedAdminPassword = await bcrypt.hash('admin123', salt);
    const hashedUserPassword = await bcrypt.hash('user123', salt);

    const users = await User.create([
      {
        name: 'FinWise Admin',
        email: 'admin@finwise.com',
        password: 'admin123', // schema pre-save encrypts it, but we can also write it directly
        role: 'admin',
        isVerified: true
      },
      {
        name: 'John Doe',
        email: 'user@finwise.com',
        password: 'user123',
        role: 'user',
        isVerified: true,
        profile: {
          annualIncome: 1200000,
          employmentType: 'Salaried',
          companyName: 'Tech Solutions Ltd',
          creditScore: 780,
          existingEmi: 5000,
          state: 'Maharashtra',
          age: 28,
          gender: 'Male',
          city: 'Mumbai'
        }
      }
    ]);
    console.log('Users seeded.');

    // 2. Seed Banks
    const banks = await Bank.create([
      { name: 'SBI', logo: '🏦 SBI', type: 'Government', rating: 4.5, baseInterestRate: 7.0 },
      { name: 'Bank of Baroda', logo: '🍊 BoB', type: 'Government', rating: 4.2, baseInterestRate: 7.2 },
      { name: 'PNB', logo: '🟡 PNB', type: 'Government', rating: 3.9, baseInterestRate: 7.4 },
      { name: 'Canara Bank', logo: '🔵 Canara', type: 'Government', rating: 4.0, baseInterestRate: 7.5 },
      { name: 'Union Bank', logo: '🔴 Union', type: 'Government', rating: 4.1, baseInterestRate: 7.4 },
      { name: 'HDFC Bank', logo: '🟦 HDFC', type: 'Private', rating: 4.7, baseInterestRate: 7.8 },
      { name: 'ICICI Bank', logo: '🟧 ICICI', type: 'Private', rating: 4.6, baseInterestRate: 7.9 },
      { name: 'Axis Bank', logo: '🟪 Axis', type: 'Private', rating: 4.4, baseInterestRate: 8.0 },
      { name: 'Kotak Bank', logo: '🟥 Kotak', type: 'Private', rating: 4.5, baseInterestRate: 7.75 },
      { name: 'Yes Bank', logo: '🔹 Yes', type: 'Private', rating: 3.8, baseInterestRate: 8.5 }
    ]);
    console.log('Banks seeded.');

    const bankMap = {};
    banks.forEach(b => {
      bankMap[b.name] = b._id;
    });

    // 3. Seed Loan Products
    const loanProducts = await LoanProduct.create([
      // SBI
      {
        bank: bankMap['SBI'],
        type: 'Home Loan',
        interestRate: 8.4,
        processingFee: 0.35,
        minAmount: 1000000,
        maxAmount: 100000000,
        tenureMonths: 360,
        approvalTimeDays: 10,
        cashbackAmount: 10000,
        hiddenCharges: 'Legal audit charges up to ₹5000',
        eligibilityCriteria: 'Minimum Age 21, Credit Score > 700, Salaried or Self-Employed.',
        requiredDocuments: ['Aadhaar', 'PAN', '3 Yrs ITR', 'Property Title Deed'],
        faqs: [
          { question: 'What is the maximum tenure?', answer: 'Up to 30 years (360 months).' },
          { question: 'Can I prepay the loan?', answer: 'Yes, there are zero foreclosure charges for floating interest rates.' }
        ]
      },
      {
        bank: bankMap['SBI'],
        type: 'Personal Loan',
        interestRate: 10.5,
        processingFee: 1.0,
        minAmount: 50000,
        maxAmount: 2000000,
        tenureMonths: 72,
        approvalTimeDays: 4,
        cashbackAmount: 1500,
        hiddenCharges: 'Stamp duty at actuals',
        eligibilityCriteria: 'Income > ₹25k/month. Stable job with Government or Reputed corporate.',
        requiredDocuments: ['Aadhaar', 'PAN', '3 Months Pay Slips', 'Bank Statements'],
        faqs: [
          { question: 'Is security required?', answer: 'No, this is an unsecured personal loan.' }
        ]
      },
      {
        bank: bankMap['SBI'],
        type: 'Education Loan',
        interestRate: 8.85,
        processingFee: 0.0,
        minAmount: 100000,
        maxAmount: 15000000,
        tenureMonths: 180,
        approvalTimeDays: 7,
        cashbackAmount: 2000,
        eligibilityCriteria: 'Indian National. Secured admission in recognized course in India/Abroad.',
        requiredDocuments: ['Aadhaar', 'PAN', 'Admission Letter', 'Co-applicant Income Proof'],
        faqs: [
          { question: 'Is there a moratorium period?', answer: 'Yes, course duration + 1 year.' }
        ]
      },
      // HDFC
      {
        bank: bankMap['HDFC Bank'],
        type: 'Personal Loan',
        interestRate: 10.75,
        processingFee: 1.5,
        minAmount: 100000,
        maxAmount: 4000000,
        tenureMonths: 60,
        approvalTimeDays: 2,
        cashbackAmount: 2500,
        hiddenCharges: 'Convenience fee ₹999',
        eligibilityCriteria: 'Age 21-60. Income > ₹30k/month. Minimum 2 years of employment.',
        requiredDocuments: ['Aadhaar', 'PAN', 'Salary Slips', 'Form 16'],
        faqs: [
          { question: 'How quickly is the loan disbursed?', answer: 'Usually within 48 hours after verification.' }
        ]
      },
      {
        bank: bankMap['HDFC Bank'],
        type: 'Home Loan',
        interestRate: 8.5,
        processingFee: 0.5,
        minAmount: 1500000,
        maxAmount: 150000000,
        tenureMonths: 360,
        approvalTimeDays: 5,
        cashbackAmount: 12000,
        faqs: [
          { question: 'Can I apply jointly?', answer: 'Yes, co-applying with immediate family is encouraged.' }
        ]
      },
      {
        bank: bankMap['HDFC Bank'],
        type: 'Business Loan',
        interestRate: 13.5,
        processingFee: 2.0,
        minAmount: 200000,
        maxAmount: 7500000,
        tenureMonths: 48,
        approvalTimeDays: 3,
        cashbackAmount: 5000,
        eligibilityCriteria: 'Business vintage of 3+ years. Annual turnover > ₹15 Lakhs.',
        requiredDocuments: ['GST Returns', 'P&L Statement', 'Business Registration certificate'],
        faqs: [
          { question: 'Is collateral needed?', answer: 'No collateral or security is needed.' }
        ]
      },
      // ICICI
      {
        bank: bankMap['ICICI Bank'],
        type: 'Vehicle Loan',
        interestRate: 8.75,
        processingFee: 1.0,
        minAmount: 100000,
        maxAmount: 5000000,
        tenureMonths: 84,
        approvalTimeDays: 3,
        cashbackAmount: 3000,
        eligibilityCriteria: 'Age 21-65. Annual income of ₹2.5L minimum.',
        requiredDocuments: ['Aadhaar', 'PAN', 'Address proof', 'Income document'],
        faqs: [
          { question: 'What is the maximum financing?', answer: 'Up to 100% on-road price for select models.' }
        ]
      },
      {
        bank: bankMap['ICICI Bank'],
        type: 'Gold Loan',
        interestRate: 7.9,
        processingFee: 0.5,
        minAmount: 10000,
        maxAmount: 2000000,
        tenureMonths: 12,
        approvalTimeDays: 1,
        cashbackAmount: 1000,
        eligibilityCriteria: 'Must possess 18-22 karat gold ornaments.',
        requiredDocuments: ['Aadhaar Card', 'PAN Card'],
        faqs: [
          { question: 'How is gold evaluated?', answer: 'At bank counter by certified appraiser instantly.' }
        ]
      },
      // Axis
      {
        bank: bankMap['Axis Bank'],
        type: 'Business Loan',
        interestRate: 14.0,
        processingFee: 1.75,
        minAmount: 300000,
        maxAmount: 5000000,
        tenureMonths: 60,
        approvalTimeDays: 4,
        cashbackAmount: 4000,
        eligibilityCriteria: 'Self-employed individuals, Partnership firms, Private Ltd Companies.',
        requiredDocuments: ['ITR', 'Audited Balance Sheets', 'Bank Statements']
      },
      // Bank of Baroda
      {
        bank: bankMap['Bank of Baroda'],
        type: 'Agriculture Loan',
        interestRate: 7.2,
        processingFee: 0.0,
        minAmount: 20000,
        maxAmount: 5000000,
        tenureMonths: 60,
        approvalTimeDays: 6,
        cashbackAmount: 500,
        eligibilityCriteria: 'Must be an active farmer or owner of arable agricultural lands.',
        requiredDocuments: ['Land Possession Certificate (LPC)', 'Aadhaar Card', 'KCC Passbook']
      }
    ]);
    console.log('Loan Products seeded.');

    // 4. Seed Investment Schemes
    const investmentSchemes = await InvestmentScheme.create([
      // SBI
      {
        bank: bankMap['SBI'],
        type: 'FD',
        interestRate: 6.8,
        minAmount: 1000,
        maxAmount: 10000000,
        lockInYears: 5,
        riskLevel: 'Low',
        taxBenefits: true,
        description: 'SBI Tax Savings Scheme provides safety and stable yields, qualifying for Section 80C deductions.',
        faqs: [
          { question: 'What is the lock-in duration?', answer: '5 years for the Tax Saving FD option.' }
        ]
      },
      {
        bank: bankMap['SBI'],
        type: 'PPF',
        interestRate: 7.1,
        minAmount: 500,
        maxAmount: 150000,
        lockInYears: 15,
        riskLevel: 'Low',
        taxBenefits: true,
        description: 'Public Provident Fund (PPF) backed by Government of India. Triple E tax status.',
        faqs: [
          { question: 'Can I withdraw early?', answer: 'Partial withdrawals allowed from the 7th year under conditions.' }
        ]
      },
      {
        bank: bankMap['SBI'],
        type: 'RD',
        interestRate: 6.5,
        minAmount: 100,
        maxAmount: 1000000,
        lockInYears: 3,
        riskLevel: 'Low',
        taxBenefits: false,
        description: 'Regular Monthly Recurring Deposit scheme with interest compounding quarterly.'
      },
      // HDFC FD
      {
        bank: bankMap['HDFC Bank'],
        type: 'FD',
        interestRate: 7.25,
        minAmount: 5000,
        maxAmount: 20000000,
        lockInYears: 1,
        riskLevel: 'Low',
        taxBenefits: false,
        description: 'HDFC High Yield Term Deposit. Premature withdrawal allowed with minor penalty.'
      },
      // Kotak
      {
        bank: bankMap['Kotak Bank'],
        type: 'Sukanya Samriddhi',
        interestRate: 8.2,
        minAmount: 250,
        maxAmount: 150000,
        lockInYears: 15,
        riskLevel: 'Low',
        taxBenefits: true,
        description: 'Special savings scheme for the girl child. Highest interest rate in government-backed options.'
      },
      // Govt Bonds
      {
        bank: bankMap['Bank of Baroda'],
        type: 'Government Bonds',
        interestRate: 7.4,
        minAmount: 10000,
        maxAmount: 5000000,
        lockInYears: 7,
        riskLevel: 'Low',
        taxBenefits: false,
        description: 'Reserve Bank of India (RBI) Floating Rate Savings Bonds. Highly secure cash-backed yielding option.'
      },
      // PNB NSC
      {
        bank: bankMap['PNB'],
        type: 'NSC',
        interestRate: 7.7,
        minAmount: 1000,
        maxAmount: 5000000,
        lockInYears: 5,
        riskLevel: 'Low',
        taxBenefits: true,
        description: 'National Savings Certificate (NSC) provides robust mid-term secure savings with tax rebates.'
      }
    ]);
    console.log('Investment Schemes seeded.');

    // 5. Seed Health Insurance Plans
    const insurancePlans = await InsurancePlan.create([
      {
        companyName: 'HDFC ERGO',
        type: 'Family Floater',
        premiumBase: 1200,
        coverageAmount: 1000000,
        waitingPeriodMonths: 24,
        claimSettlementRatio: 99.1,
        networkHospitals: 12000,
        exclusions: ['Cosmetic procedures', 'Self-inflicted injuries', 'Non-medical consumables'],
        benefits: ['Cashless treatment within 4 hours', 'Restoration of sum insured', 'No Claim Bonus up to 50%'],
        faqs: [
          { question: 'Is maternity covered?', answer: 'Available as an add-on after 3 years waiting period.' }
        ]
      },
      {
        companyName: 'ICICI Lombard',
        type: 'Individual',
        premiumBase: 700,
        coverageAmount: 500000,
        waitingPeriodMonths: 36,
        claimSettlementRatio: 98.4,
        networkHospitals: 9800,
        exclusions: ['Aesthetic therapies', 'Pre-existing diseases for 3 years'],
        benefits: ['Free annual health checkup', 'Room rent capping waiver options', 'Pre & Post hospitalization coverage']
      },
      {
        companyName: 'Star Health',
        type: 'Senior Citizen',
        premiumBase: 1800,
        coverageAmount: 750000,
        waitingPeriodMonths: 12,
        claimSettlementRatio: 97.8,
        networkHospitals: 11000,
        exclusions: ['Joint replacement within first 12 months unless accidental'],
        benefits: ['No pre-acceptance medical screening for basic entry', 'Out-patient consultations covered']
      },
      {
        companyName: 'Niva Bupa',
        type: 'Family Floater',
        premiumBase: 1050,
        coverageAmount: 1000000,
        waitingPeriodMonths: 24,
        claimSettlementRatio: 96.5,
        networkHospitals: 9200,
        benefits: ['Reassurance benefit (unlimited restores)', 'OPD dental & optical add-ons', 'Air ambulance coverage']
      },
      {
        companyName: 'Care Health',
        type: 'Critical Illness',
        premiumBase: 650,
        coverageAmount: 1500000,
        waitingPeriodMonths: 3,
        claimSettlementRatio: 95.2,
        networkHospitals: 8400,
        exclusions: ['Illness diagnosed within first 90 days', 'Alcohol/Drug addiction outcomes'],
        benefits: ['Lump-sum payout upon diagnosis of 32 covered critical illnesses', 'Global treatment coverage options']
      }
    ]);
    console.log('Health Insurance Plans seeded.');

    // 6. Seed Reviews
    await Review.create([
      {
        user: users[1]._id,
        productId: loanProducts[0]._id, // SBI Home Loan
        category: 'loan',
        rating: 5,
        comment: 'Excellent home loan options. The legal audit took a bit longer, but the interest rate is the lowest in the market.'
      },
      {
        user: users[1]._id,
        productId: loanProducts[3]._id, // HDFC Personal Loan
        category: 'loan',
        rating: 4,
        comment: 'Incredibly fast disbursement. Disbursed within 24 hours. Slightly high processing fee though.'
      },
      {
        user: users[1]._id,
        productId: investmentSchemes[1]._id, // SBI PPF
        category: 'investment',
        rating: 5,
        comment: 'The perfect tax-saving long-term investment. Highly secure and hassle-free tax rebates.'
      },
      {
        user: users[1]._id,
        productId: insurancePlans[0]._id, // HDFC Ergo Family Floater
        category: 'insurance',
        rating: 5,
        comment: 'Had to claim once last year. Seamless cashless experience. Fully recommended.'
      }
    ]);
    console.log('Reviews seeded.');

    // 7. Seed Notifications
    await Notification.create([
      {
        user: users[1]._id,
        message: 'Welcome to FinWise! Explore loan, investment and health insurance comparisons to find the best fit.',
        type: 'success',
        read: false
      }
    ]);
    console.log('Initial notification seeded.');

    console.log('All seeding operations completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Seeding failed:', error);
    process.exit(1);
  }
};

seedData();
